import { signInWithPopup, GoogleAuthProvider } from 'firebase/auth';
import { auth, googleProvider } from '../firebase';
import axios from 'axios';
import { fetchAuthenticatedApi, getAuthHeaders } from '../utils/apiAuthClient';
import {
  createTimeoutSignal,
  FOLDER_REQUEST_TIMEOUT_MS,
  UPLOAD_REQUEST_TIMEOUT_MS,
} from '../utils/uploadQueueUtils';

export const getGoogleAccessToken = () => {
  const token = localStorage.getItem('googleAccessToken');
  const timestamp = localStorage.getItem('googleTokenTimestamp');
  
  if (!token || !timestamp) return null;
  
  // Check if token is older than 55 minutes (3300 seconds)
  const isExpired = Date.now() - parseInt(timestamp) > 3300 * 1000;
  if (isExpired) return null;
  
  return token;
};

export const checkDriveStatus = async (): Promise<boolean> => {
  try {
    const res = await fetchAuthenticatedApi('/api/drive-action?action=STATUS');
    if (res.ok) {
      const data = await res.json();
      if (typeof data?.connected === 'boolean') {
        return data.connected;
      }
    }
  } catch (e) {
    console.warn('Failed to check drive status:', e);
  }
  return false;
};

export const getDriveFileStreamUrl = (fileId?: string, download = false): string => {
  if (!fileId) return '';
  return `/api/drive-action?action=GET_IMAGE&fileId=${encodeURIComponent(fileId)}${download ? '&download=1' : ''}`;
};

const handleJsonResponse = async (res: Response, defaultErrorMsg: string) => {
  const contentType = res.headers.get("content-type");
  if (!contentType || (!contentType.includes("application/json") && !contentType.includes("text/json"))) {
    const text = await res.text();
    throw new Error(`[Server Restarting] 서버 상태가 불안정하거나 재시작 중입니다 (Invalid JSON response).`);
  }
  if (!res.ok) {
    const errData = await res.json().catch(() => ({}));
    throw new Error(errData.error || defaultErrorMsg);
  }
  return await res.json();
};

export const refreshGoogleToken = async () => {
  // Fetch Client ID dynamically from server
  let customClientId = '';
  try {
    const configRes = await fetch('/api/config');
    const config = await configRes.json();
    customClientId = config.googleClientId;
  } catch (e) {
    console.error('Failed to fetch Google Config:', e);
  }

  console.log('--- Google AuthService Check ---');
  console.log('VITE_GOOGLE_CLIENT_ID Found:', !!customClientId);
  if (customClientId) {
    console.log('Using Custom Client ID:', customClientId.slice(0, 10) + '...');
  }
  
  // Clear old token to avoid using stale default project token
  localStorage.removeItem('googleAccessToken');
  localStorage.removeItem('googleTokenTimestamp');

  if (customClientId) {
    const redirectUri = window.location.origin;
    const scope = encodeURIComponent('https://www.googleapis.com/auth/drive https://www.googleapis.com/auth/spreadsheets https://www.googleapis.com/auth/drive.file');
    const authUrl = `https://accounts.google.com/o/oauth2/v2/auth?client_id=${customClientId}&redirect_uri=${redirectUri}&response_type=token&scope=${scope}&prompt=consent`;
    
    // Help the user know what URL to register
    console.log('--- Google OAuth Debug ---');
    console.log('Current Redirect URI:', redirectUri);
    console.log('If you see 400 redirect_uri_mismatch, add the above URI to your Google Console.');
    
    const popup = window.open(authUrl, 'google-auth', 'width=500,height=600');
    
    if (!popup || popup.closed || typeof popup.closed === 'undefined') {
      alert(`인증 팝업이 차단되었습니다.\n\n해결 방법:\n1. 브라우저 주소창 오른쪽 [팝업 차단] 아이콘 클릭\n2. '항상 허용' 선택 후 다시 시도\n\n또는 구글 콘솔에 아래 URI를 등록했는지 확인하세요:\n${redirectUri}`);
      return null;
    }
    
    return new Promise<string | null>((resolve) => {
      const checkPopup = setInterval(() => {
        try {
          if (!popup || popup.closed) {
            clearInterval(checkPopup);
            resolve(null);
            return;
          }
          
          const hash = popup.location.hash;
          if (hash) {
            const params = new URLSearchParams(hash.substring(1));
            const accessToken = params.get('access_token');
            if (accessToken) {
              localStorage.setItem('googleAccessToken', accessToken);
              localStorage.setItem('googleTokenTimestamp', Date.now().toString());
              popup.close();
              clearInterval(checkPopup);
              resolve(accessToken);
            }
          }
        } catch (e) {
          // Cross-origin context
        }
      }, 500);
    });
  }

  // Fallback to Firebase Google Auth
  googleProvider.setCustomParameters({ prompt: 'consent' });
  const result = await signInWithPopup(auth, googleProvider);
  const credential = GoogleAuthProvider.credentialFromResult(result);
  if (credential?.accessToken) {
    localStorage.setItem('googleAccessToken', credential.accessToken);
    localStorage.setItem('googleTokenTimestamp', Date.now().toString());
    return credential.accessToken;
  }
  return null;
};

const handleGoogleApiError = (data: any, status: number, statusText: string) => {
  const message = data?.error?.message || statusText;

  if (status === 403 && (message.includes('insufficient authentication scopes') || message.includes('scope'))) {
    return new Error('구글 드라이브 접근 권한이 부족합니다. 로그아웃 후 다시 로그인하여 [구글 드라이브 모든 파일 보기 및 관리] 권한을 반드시 체크해 주세요.');
  }
  
  if (status === 403 && (message.includes('disabled') || message.includes('not been used'))) {
    let projectId = 'Unknown';
    try {
      const links = data?.error?.details?.find((d: any) => d.links)?.links;
      if (links && links[0]?.url) {
        projectId = links[0].url.split('project=')[1] || 'Unknown';
      } else if (message.includes('project')) {
        const match = message.match(/project ([0-9]+)/);
        if (match) projectId = match[1];
      }
    } catch (e) {}
    
    // Clear token if project mismatch occurs
    localStorage.removeItem('googleAccessToken');
    localStorage.removeItem('googleTokenTimestamp');

    return new Error(`Google Drive API 프로젝트 설정 오류 발생!
      \n실제 사용된 프로젝트: [${projectId}]
      \n\n해결 방법:
      \n1. AI Studio [Settings] ➔ [Environment Variables]에서 'VITE_GOOGLE_CLIENT_ID' 값이 구글 클라우드 콘솔의 사용자 설정 값과 정확히 일치하는지 확인하세요.
      \n2. 설정을 저장한 후, 현재 화면을 새로고침하고 '로그아웃' ➔ '다시 로그인' 하세요.
      \n3. 구글 클라우드 프로젝트에서 Drive API가 활성화되어 있는지 확인해 주세요.`);
  }

  return new Error(`구글 드라이브 작업 실패 (${status}): ${message}`);
};

export const uploadFileToDrive = async (
  file: File, 
  category: string, 
  userName: string,
  onProgress?: (progress: number) => void,
  signal?: AbortSignal,
  taskFolder?: string,
  targetFolderId?: string
): Promise<{ id: string, webViewLink: string, folderId: string }> => {
  // Client-side size limit check (e.g. 1GB)
  const MAX_FILE_SIZE = 1000 * 1024 * 1024; 
  if (file.size > MAX_FILE_SIZE) {
    throw new Error(`파일 크기가 너무 큽니다. (최대 1GB까지 지원합니다. 현재: ${(file.size / (1024 * 1024)).toFixed(1)}MB)`);
  }

  try {
    let folderId = targetFolderId;

    // Defensive check: If taskFolder is passed as a Drive ID (e.g., alphanumeric string > 20 chars without spaces)
    // and targetFolderId is missing, treat it directly as targetFolderId instead of a folder name.
    if (!folderId && taskFolder && typeof taskFolder === 'string') {
      const trimmed = taskFolder.trim();
      if (/^[a-zA-Z0-9_-]{20,}$/.test(trimmed)) {
        console.warn(`[uploadFileToDrive] taskFolder appears to be a Drive ID (${trimmed}). Promoting to targetFolderId directly.`);
        folderId = trimmed;
      }
    }
    
    if (!folderId) {
      // 1. Prepare folder structure through server (using admin credentials)
      if (onProgress) onProgress(5);
      const folderTimeout = createTimeoutSignal(FOLDER_REQUEST_TIMEOUT_MS, signal);
      let folderRes: Response;
      try {
        folderRes = await fetchAuthenticatedApi('/api/ensure-folder', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ 
            category, 
            userName, 
            taskFolder,
            userEmail: auth.currentUser?.email 
          }),
          signal: folderTimeout.signal
        });
      } catch (err: any) {
        if (folderTimeout.didTimeout()) {
          throw new Error('폴더 준비 요청 시간이 초과되었습니다. 다시 시도해 주세요.');
        }
        throw err;
      } finally {
        folderTimeout.cleanup();
      }
      
      let folderData;
      const folderText = await folderRes.text();
      try {
        folderData = JSON.parse(folderText);
      } catch (e) {
        console.error('Failed to parse folder response:', folderText);
        throw new Error(`관리자 드라이브 서버 응답 오류 (Folder): ${folderRes.status} ${folderRes.statusText}`);
      }

      if (!folderRes.ok) {
        throw new Error(`관리자 드라이브 폴더 준비 실패: ${folderData.error || folderRes.statusText}`);
      }
      folderId = folderData.folderId as string;
    }
    
    if (onProgress) onProgress(10);

    // 2. Get a resumable upload session URL from the server
    const sessionTimeout = createTimeoutSignal(FOLDER_REQUEST_TIMEOUT_MS, signal);
    let sessionRes: Response;
    try {
      sessionRes = await fetchAuthenticatedApi('/api/drive-action', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          action: 'UPLOAD_SESSION',
          folderId,
          filename: file.name,
          contentType: file.type,
          fileSize: file.size,
          origin: window.location.origin // CRITICAL for CORS
        }),
        signal: sessionTimeout.signal
      });
    } catch (err: any) {
      if (sessionTimeout.didTimeout()) {
        throw new Error('업로드 세션 생성 시간이 초과되었습니다. 다시 시도해 주세요.');
      }
      throw err;
    } finally {
      sessionTimeout.cleanup();
    }

    let sessionData;
    const sessionText = await sessionRes.text();
    try {
      sessionData = JSON.parse(sessionText);
    } catch (e) {
      console.error('Failed to parse session response:', sessionText);
      throw new Error(`관리자 드라이브 서버 응답 오류 (Session): ${sessionRes.status} ${sessionRes.statusText}`);
    }

    if (!sessionRes.ok) {
      throw new Error(`관리자 드라이브 세션 생성 실패: ${sessionData.error || sessionRes.statusText}`);
    }
    const { uploadUrl } = sessionData;
    if (!uploadUrl || typeof uploadUrl !== 'string' || !uploadUrl.startsWith('https://')) {
      throw new Error(`관리자 드라이브 세션 생성 오류: 유효한 업로드 URL을 받지 못했습니다 (${uploadUrl})`);
    }

    // 3. Upload file DIRECTLY to Google (via the session URL)
    try {
      return await uploadDirectlyToGoogle(uploadUrl, file, folderId, onProgress, signal);
    } catch (directError: any) {
      console.warn('Direct upload to Google failed:', directError);
      
      // If it's a known cancellation, don't fallback
      if (directError.message?.includes('취소') || directError.message?.includes('aborted')) {
        throw directError;
      }

      // Handle specific Network Error / Blocked cases
      const isNetworkError = directError.message?.includes('네트워크') || directError.message?.includes('block');
      if (isNetworkError) {
        throw new Error(`구글 서버와 직접 통신 중 오류가 발생했습니다.\n\n해결 방법:\n1. 브라우저의 '광고 차단' 확장 프로그램(AdBlock, uBlock 등)을 이 사이트에서 비활성화하세요.\n2. 브라우저의 '개인정보 보호 모드(InPrivate/Incognito)'를 끄고 시도해 보세요.\n3. 회사/공공기관 네트워크라면 구글 서비스 통신이 제한되었을 수 있습니다.`);
      }

      throw directError;
    }

  } catch (error: any) {
    if (axios.isCancel(error) || error.message?.includes('취소') || error.message?.includes('aborted')) {
      throw new Error('업로드가 취소되었습니다.');
    }
    console.error('Drive upload failed detail:', error);
    const msg = error.message || '알 수 없는 오류가 발생했습니다.';
    throw new Error(`관리자 드라이브 업로드 실패: ${msg}`);
  }
};

const uploadDirectlyToGoogle = async (
  uploadUrl: string, 
  file: File, 
  folderId: string, 
  onProgress?: (progress: number) => void,
  signal?: AbortSignal
): Promise<{ id: string, webViewLink: string, folderId: string }> => {
  return new Promise((resolve, reject) => {
    if (!uploadUrl || typeof uploadUrl !== 'string' || !uploadUrl.startsWith('https://')) {
      return reject(new Error(`유효하지 않은 구글 업로드 URL: ${uploadUrl}`));
    }
    const xhr = new XMLHttpRequest();
    xhr.open('PUT', uploadUrl);
    xhr.setRequestHeader('Content-Type', file.type);

    let inactivityTimer: ReturnType<typeof setTimeout> | null = null;
    let timedOut = false;

    const clearInactivityTimer = () => {
      if (inactivityTimer) {
        clearTimeout(inactivityTimer);
        inactivityTimer = null;
      }
    };

    const resetInactivityTimer = () => {
      clearInactivityTimer();
      inactivityTimer = setTimeout(() => {
        timedOut = true;
        xhr.abort();
      }, UPLOAD_REQUEST_TIMEOUT_MS);
    };

    resetInactivityTimer();

    xhr.upload.onprogress = (event) => {
      resetInactivityTimer();
      if (event.lengthComputable && onProgress) {
        const percent = 10 + Math.round((event.loaded * 90) / event.total);
        onProgress(Math.min(100, percent));
      }
    };

    const cleanupAbort = () => {
      clearInactivityTimer();
      if (signal && onAbortHandler) {
        signal.removeEventListener('abort', onAbortHandler);
      }
    };

    const onAbortHandler = () => {
      xhr.abort();
    };

    xhr.onload = () => {
      cleanupAbort();
      if (xhr.status >= 200 && xhr.status < 300) {
        if (onProgress) onProgress(100);
        try {
          const response = JSON.parse(xhr.responseText);
          const fileId = response.id || 'done';
          if (fileId && fileId !== 'done') {
            fetchAuthenticatedApi('/api/drive-action', {
              method: 'POST',
              headers: { 'Content-Type': 'application/json' },
              body: JSON.stringify({ action: 'SHARE_FILE', fileId }),
            }).catch(() => {});
          }
          resolve({ 
            id: fileId, 
            webViewLink: response.webViewLink || '', 
            folderId 
          });
        } catch (e) {
          resolve({ id: 'done', webViewLink: '', folderId });
        }
      } else {
        try {
          const errData = JSON.parse(xhr.responseText);
          reject(handleGoogleApiError(errData, xhr.status, xhr.statusText));
        } catch (e) {
          reject(new Error(`구글 서버 업로드 응답 오류 (${xhr.status}): ${xhr.statusText}`));
        }
      }
    };

    xhr.onerror = () => {
      cleanupAbort();
      reject(new Error('네트워크 차단됨 (CORS/광고차단 등)'));
    };

    xhr.onabort = () => {
      cleanupAbort();
      if (timedOut) {
        reject(new Error('업로드 응답 시간이 초과되었습니다. 네트워크 상태를 확인하고 다시 시도해 주세요.'));
      } else {
        reject(new Error('업로드가 취소되었습니다.'));
      }
    };

    if (signal) {
      if (signal.aborted) {
        cleanupAbort();
        return reject(new Error('업로드가 취소되었습니다.'));
      }
      signal.addEventListener('abort', onAbortHandler, { once: true });
    }

    xhr.send(file);
  });
};

const uploadThroughServerProxy = async (
  file: File,
  folderId: string,
  onProgress?: (progress: number) => void,
  signal?: AbortSignal
): Promise<{ id: string, webViewLink: string, folderId: string }> => {
  const formData = new FormData();
  formData.append('file', file);
  formData.append('folderId', folderId);
  formData.append('filename', file.name);

  const authHeaders = await getAuthHeaders({ 'Content-Type': 'multipart/form-data' });
  const res = await axios.post('/api/drive-upload', formData, {
    headers: authHeaders,
    onUploadProgress: (progressEvent) => {
      if (onProgress && progressEvent.total) {
        const percent = 40 + Math.round((progressEvent.loaded * 60) / progressEvent.total);
        onProgress(percent);
      }
    },
    signal
  });

  return { ...res.data, folderId };
};

export const deleteFileFromDrive = async (fileId: string) => {
  try {
    const res = await fetchAuthenticatedApi('/api/drive-action', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ action: 'DELETE_FILE', fileId }),
    });
    if (!res.ok) {
      const data = await res.json().catch(() => ({}));
      throw new Error(data.error || 'Failed to delete file from Drive');
    }
    return await res.json();
  } catch (error) {
    console.error('Error deleting file from Drive:', error);
    throw error;
  }
};

export const deleteFolderFromDrive = async (folderId: string) => {
  try {
    const res = await fetchAuthenticatedApi('/api/drive-action', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ action: 'DELETE_FOLDER', folderId }),
    });
    if (!res.ok) {
      const data = await res.json().catch(() => ({}));
      throw new Error(data.error || 'Failed to delete folder from Drive');
    }
    return await res.json();
  } catch (error) {
    console.error('Error deleting folder from Drive:', error);
    throw error;
  }
};

export const deleteRootDriveFolder = async () => {
  try {
    const res = await fetchAuthenticatedApi('/api/drive-root-folder', {
      method: 'DELETE',
    });
    if (!res.ok) {
      throw new Error('Failed to delete root folder from Drive');
    }
    return await res.json();
  } catch (error) {
    console.error('Error deleting root folder from Drive:', error);
    throw error;
  }
};

export const renameDriveFolder = async (folderId: string, newName: string) => {
  try {
    const res = await fetchAuthenticatedApi('/api/rename-drive-folder', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ folderId, newName })
    });
    if (!res.ok) {
      throw new Error('Failed to rename folder in Drive');
    }
    return await res.json();
  } catch (error) {
    console.error('Error renaming drive folder:', error);
    throw error;
  }
};

export const renameDriveFile = async (fileId: string, newName: string) => {
  try {
    const res = await fetchAuthenticatedApi('/api/rename-drive-file', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ fileId, newName })
    });
    if (!res.ok) {
      throw new Error('Failed to rename file in Drive');
    }
    return await res.json();
  } catch (error) {
    console.error('Error renaming drive file:', error);
    throw error;
  }
};

export const fetchTemplatesFromDrive = async () => {
  const res = await fetchAuthenticatedApi('/api/drive-action?action=GET_TEMPLATES');
  if (!res.ok) {
    const errData = await res.json().catch(() => ({}));
    throw new Error(errData.error || 'Failed to fetch templates from Drive');
  }
  const data = await res.json().catch(() => []);
  return Array.isArray(data) ? data : [];
};

export const uploadMarkdownImageToDrive = async (
  file: File, 
  title?: string,
  onProgress?: (progress: number) => void,
  signal?: AbortSignal,
  paths?: string[]
): Promise<string> => {
  try {
    const folderRes = await fetchAuthenticatedApi('/api/ensure-markdown-images-folder', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ subFolder: title, paths }),
      signal
    });
    
    if (!folderRes.ok) {
      const errData = await folderRes.json();
      throw new Error(errData.error || 'Failed to prepare image folder');
    }
    const { folderId } = await folderRes.json();

    const baseName = title ? `${title}_${Date.now()}` : `markdown_${Date.now()}`;
    const filename = `${baseName}_${file.name}`;

    const sessionRes = await fetchAuthenticatedApi('/api/drive-action', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        action: 'UPLOAD_SESSION',
        folderId,
        filename,
        contentType: file.type,
        fileSize: file.size,
        origin: window.location.origin
      }),
      signal
    });

    let sessionData;
    try {
      sessionData = await sessionRes.json();
    } catch {
      throw new Error(`관리자 드라이브 서버 응답 오류 (Session)`);
    }

    if (!sessionRes.ok) {
      throw new Error(`관리자 드라이브 세션 생성 실패: ${sessionData.error || sessionRes.statusText}`);
    }
    const { uploadUrl } = sessionData;
    if (!uploadUrl || typeof uploadUrl !== 'string' || !uploadUrl.startsWith('https://')) {
      throw new Error(`관리자 드라이브 세션 생성 오류: 유효한 업로드 URL을 받지 못했습니다 (${uploadUrl})`);
    }

    try {
      const result = await uploadDirectlyToGoogle(uploadUrl, file, folderId, onProgress, signal);
      
      // Make it public manually after upload using another endpoint, or just return proxy URL.
      if (result.id && result.id !== 'done') {
        // We can just rely on the proxy since makePublic was only useful directly.
        return `/api/drive-action?action=GET_IMAGE&fileId=${result.id}`;
      }
      
      return result.webViewLink;
    } catch (directError: any) {
      console.warn('Direct upload to Google failed:', directError);
      
      if (directError.message?.includes('취소') || directError.message?.includes('aborted')) {
        throw directError;
      }
      throw new Error(`구글 서버 업로드 실패: ${directError.message}`);
    }

  } catch (error: any) {
    if (axios.isCancel(error) || error.message?.includes('취소') || error.message?.includes('aborted')) {
      throw new Error('업로드가 취소되었습니다.');
    }
    console.error('Markdown image upload failed:', error);
    throw new Error(error.message || 'Failed to upload image');
  }
};

export const extractDriveImageIds = (markdown: string): string[] => {
  if (!markdown) return [];
  const regex = /\/api\/(?:drive-image\/|drive-action\?action=GET_IMAGE&fileId=)([a-zA-Z0-9_-]+)/g;
  const matches = [...markdown.matchAll(regex)];
  return matches.map(m => m[1]);
};

export const cleanupMarkdownImages = async (deletedFileIds: string[], title?: string, paths?: string[]) => {
  if (!deletedFileIds || deletedFileIds.length === 0) return;
  try {
    const res = await fetchAuthenticatedApi('/api/cleanup-markdown-images', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ deletedFileIds, title, paths })
    });
    if (!res.ok) {
      console.warn('Failed to cleanup markdown images');
    }
  } catch (error) {
    console.error('Cleanup markdown images error:', error);
  }
};

export const uploadTemplateToDrive = async (
  file: File,
  category: string,
  templateName: string,
  onProgress?: (progress: number) => void,
  signal?: AbortSignal
): Promise<{ id: string, webViewLink: string, folderId: string }> => {
  try {
    // 1. Ensure category folder in Templates (admin-verified)
    if (onProgress) onProgress(5);
    const folderRes = await fetchAuthenticatedApi('/api/ensure-template-folder', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ category, templateName }),
      signal
    });

    if (!folderRes.ok) {
      const errData = await folderRes.json().catch(() => ({}));
      throw new Error(errData.error || '서식 폴더 준비에 실패했습니다.');
    }
    const { folderId } = await folderRes.json();

    // 2. Request a resumable upload session URL via /api/drive-action (avoids Vercel 4.5MB limit)
    if (onProgress) onProgress(10);
    const sessionRes = await fetchAuthenticatedApi('/api/drive-action', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        action: 'UPLOAD_SESSION',
        folderId,
        filename: file.name,
        contentType: file.type || 'application/pdf',
        fileSize: file.size,
        origin: window.location.origin,
      }),
      signal,
    });

    const sessionData = await sessionRes.json().catch(() => ({}));
    if (!sessionRes.ok) {
      throw new Error(sessionData.error || '서식 업로드 세션 생성에 실패했습니다.');
    }
    const { uploadUrl } = sessionData;
    if (!uploadUrl || typeof uploadUrl !== 'string' || !uploadUrl.startsWith('https://')) {
      throw new Error('유효한 업로드 URL을 받지 못했습니다.');
    }

    // 3. Upload file directly to Google Drive using the resumable session URL
    const uploaded = await uploadDirectlyToGoogle(uploadUrl, file, folderId, onProgress, signal);

    // 4. Preserve previous public reader permission behavior (non-fatal if Drive policy blocks)
    if (uploaded?.id && uploaded.id !== 'done') {
      try {
        await fetchAuthenticatedApi('/api/drive-action', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ action: 'SHARE_FILE', fileId: uploaded.id }),
          signal,
        });
      } catch (permErr) {
        console.warn('Template public permission setting skipped:', permErr);
      }
    }

    return uploaded;
  } catch (error: any) {
    console.error('Template upload failed:', error);
    throw new Error(error.message || 'Failed to upload template');
  }
};

export const ensureCustomerFolder = async (
  customerId: string,
  customerData?: string | Record<string, any>
): Promise<{
  folderId: string;
  subfolders: {
    passport: string;
    alien_registration_card: string;
    common: string;
    etc: string;
  };
}> => {
  try {
    const payload: Record<string, any> = {
      customerId,
      userEmail: auth.currentUser?.email,
    };

    if (typeof customerData === 'string') {
      payload.customerName = customerData;
    } else if (customerData && typeof customerData === 'object') {
      Object.assign(payload, customerData);
    }

    const res = await fetchAuthenticatedApi('/api/ensure-folder', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ ...payload, type: 'CUSTOMER' }),
    });
    if (!res.ok) {
      const data = await res.json().catch(() => ({}));
      throw new Error(data.error || '고객 폴더 생성에 실패했습니다.');
    }
    return await res.json();
  } catch (error: any) {
    console.error('ensureCustomerFolder failed:', error);
    throw new Error(error.message || '고객 폴더 생성 중 오류가 발생했습니다.');
  }
};

export interface EnsureJobSeekerFolderResult {
  success: boolean;
  managementNo: string;
  customerId: string;
  driveFolderId: string;
  driveFolderName: string;
  driveFolderWebViewLink: string;
}

export const ensureJobSeekerFolder = async (
  customerId: string,
  managementNo: string,
  customerData?: string | Record<string, any>
): Promise<EnsureJobSeekerFolderResult> => {
  try {
    const payload: Record<string, any> = {
      customerId,
      managementNo,
      userEmail: auth.currentUser?.email,
      type: 'JOB_SEEKER',
    };

    if (typeof customerData === 'string') {
      payload.customerName = customerData;
    } else if (customerData && typeof customerData === 'object') {
      Object.assign(payload, customerData);
    }

    const res = await fetchAuthenticatedApi('/api/ensure-folder', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload),
    });
    if (!res.ok) {
      const data = await res.json().catch(() => ({}));
      throw new Error(data.error || '구직자 전용 드라이브 폴더 생성에 실패했습니다.');
    }
    return await res.json();
  } catch (error: any) {
    console.error('ensureJobSeekerFolder failed:', error);
    throw new Error(error.message || '구직자 폴더 생성 중 오류가 발생했습니다.');
  }
};

export type TrashDriveFileResult = 'SUCCESS' | 'NOT_FOUND' | 'ERROR';

export const trashDriveFile = async (fileId: string): Promise<TrashDriveFileResult> => {
  try {
    const res = await fetchAuthenticatedApi('/api/drive-action', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ action: 'TRASH', fileId }),
    });
    if (res.ok) {
      const data = await res.json().catch(() => ({}));
      if (data.message && typeof data.message === 'string' && data.message.includes('already not found')) {
        return 'NOT_FOUND';
      }
      return 'SUCCESS';
    }
    if (res.status === 404) {
      return 'NOT_FOUND';
    }
    return 'ERROR';
  } catch (error) {
    console.error('trashDriveFile failed:', error);
    return 'ERROR';
  }
};

export interface EnsureTaskFolderResult {
  success: boolean;
  serialNumber: string;
  customerId: string;
  taskId: string | null;
  driveFolderId: string;
  driveFolderName: string;
  driveFolderWebViewLink: string;
}

export const ensureTaskFolderInDrive = async (params: {
  customerId: string;
  taskId?: string;
  serialNumber: string;
  taskContent?: string;
  customerName?: string;
}): Promise<EnsureTaskFolderResult> => {
  try {
    const res = await fetchAuthenticatedApi('/api/ensure-folder', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        ...params,
        type: 'TASK',
        userEmail: auth.currentUser?.email,
      }),
    });
    if (!res.ok) {
      const data = await res.json().catch(() => ({}));
      throw new Error(data.error || '업무 전용 드라이브 폴더 생성에 실패했습니다.');
    }
    return await res.json();
  } catch (error: any) {
    console.error('ensureTaskFolderInDrive failed:', error);
    throw new Error(error.message || '업무 폴더 생성 중 오류가 발생했습니다.');
  }
};

export const moveDriveFile = async (
  fileId: string,
  addParents: string,
  removeParents?: string,
  options?: { removeCurrentParents?: boolean }
): Promise<{ success: boolean; alreadyInTarget?: boolean; file: any; prevParents?: string[] }> => {
  try {
    const res = await fetchAuthenticatedApi('/api/drive-action', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        action: 'MOVE_FILE',
        fileId,
        addParents,
        removeParents,
        ...(options?.removeCurrentParents ? { removeCurrentParents: true } : {}),
      }),
    });
    if (!res.ok) {
      const data = await res.json().catch(() => ({}));
      throw new Error(data.error || '파일 이동에 실패했습니다.');
    }
    return await res.json();
  } catch (error: any) {
    console.error('moveDriveFile failed:', error);
    throw new Error(error.message || '파일 이동 중 오류가 발생했습니다.');
  }
};

export interface DriveFileInfo {
  id: string;
  name: string;
  mimeType: string;
  size?: number | string;
  webViewLink?: string;
  modifiedTime?: string;
  parents?: string[];
}

export const listDriveFolder = async (folderId: string): Promise<DriveFileInfo[]> => {
  try {
    const res = await fetchAuthenticatedApi(`/api/drive-action?action=LIST_FOLDER&folderId=${encodeURIComponent(folderId)}`);
    if (!res.ok) {
      const data = await res.json().catch(() => ({}));
      throw new Error(data.error || '폴더 목록 조회에 실패했습니다.');
    }
    const data = await res.json();
    return data.files || [];
  } catch (error: any) {
    console.error('listDriveFolder failed:', error);
    throw new Error(error.message || '구글 드라이브 폴더 조회 중 오류가 발생했습니다.');
  }
};

export interface EnsureCompanyFolderResult {
  success: boolean;
  folderId: string;
  driveFolderId: string;
  driveFolderName: string;
  driveFolderWebViewLink: string;
}

export const ensureCompanyFolder = async (
  companyId: string,
  companyName: string,
  extraData?: Record<string, any>
): Promise<EnsureCompanyFolderResult> => {
  try {
    const payload: Record<string, any> = {
      jobId: companyId,
      companyId,
      companyName,
      userEmail: auth.currentUser?.email,
      type: 'JOB_COMPANY',
      ...extraData,
    };

    const res = await fetchAuthenticatedApi('/api/ensure-folder', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload),
    });
    if (!res.ok) {
      const data = await res.json().catch(() => ({}));
      throw new Error(data.error || '구인회사 드라이브 폴더 생성에 실패했습니다.');
    }
    return await res.json();
  } catch (error: any) {
    console.error('ensureCompanyFolder failed:', error);
    throw new Error(error.message || '구인회사 폴더 생성 중 오류가 발생했습니다.');
  }
};

import { GuideDriveFolders } from '../types';

export interface EnsureGuidePostFolderParams {
  title: string;
  category?: string;
  postDate?: string | Date;
  targetSubType?: 'ATTACHMENT' | 'CONTENT_IMAGE' | 'ALL';
  existingFolderIds?: GuideDriveFolders;
}

export interface EnsureGuidePostFolderResult {
  success: boolean;
  folderId: string;
  targetFolderId: string;
  categoryFolderId: string;
  categoryName: string;
  postFolderId: string;
  postFolderName: string;
  attachmentFolderId: string;
  contentImageFolderId: string;
  driveFolders: GuideDriveFolders;
  webViewLink: string;
  driveFolderUrl?: string;
}

export const getYYMMDD = (val?: string | Date): string => {
  const d = val ? new Date(val) : new Date();
  const validD = isNaN(d.getTime()) ? new Date() : d;
  const yy = String(validD.getFullYear()).slice(2);
  const mm = String(validD.getMonth() + 1).padStart(2, '0');
  const dd = String(validD.getDate()).padStart(2, '0');
  return `${yy}${mm}${dd}`;
};

export const ensureGuidePostFolder = async (
  paramsOrTitle: string | EnsureGuidePostFolderParams,
  postDate?: string | Date,
  category?: string
): Promise<EnsureGuidePostFolderResult> => {
  try {
    let payload: Record<string, any>;
    if (typeof paramsOrTitle === 'string') {
      payload = {
        type: 'TASK_GUIDE',
        title: paramsOrTitle.trim(),
        postTitle: paramsOrTitle.trim(),
        postDate: postDate ? (postDate instanceof Date ? postDate.toISOString() : postDate) : undefined,
        category: category || 'etc',
        targetSubType: 'ATTACHMENT',
        userEmail: auth.currentUser?.email,
      };
    } else {
      payload = {
        type: 'TASK_GUIDE',
        title: paramsOrTitle.title.trim(),
        postTitle: paramsOrTitle.title.trim(),
        postDate: paramsOrTitle.postDate
          ? paramsOrTitle.postDate instanceof Date
            ? paramsOrTitle.postDate.toISOString()
            : paramsOrTitle.postDate
          : undefined,
        category: paramsOrTitle.category || 'etc',
        targetSubType: paramsOrTitle.targetSubType || 'ATTACHMENT',
        existingFolderIds: paramsOrTitle.existingFolderIds,
        userEmail: auth.currentUser?.email,
      };
    }

    const res = await fetchAuthenticatedApi('/api/ensure-folder', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload),
    });
    if (!res.ok) {
      const data = await res.json().catch(() => ({}));
      throw new Error(data.error || '업무톡톡 게시글 드라이브 폴더 생성에 실패했습니다.');
    }
    return await res.json();
  } catch (error: any) {
    console.error('ensureGuidePostFolder failed:', error);
    throw new Error(error.message || '업무톡톡 게시글 폴더 생성 중 오류가 발생했습니다.');
  }
};

export const uploadGuideContentImageToDrive = async (
  file: File,
  params: {
    title: string;
    category?: string;
    postDate?: string | Date;
    existingFolderIds?: GuideDriveFolders;
  },
  onProgress?: (progress: number) => void,
  signal?: AbortSignal
): Promise<{ url: string; driveFileId: string; driveFolders: GuideDriveFolders }> => {
  const folderRes = await ensureGuidePostFolder({
    title: params.title,
    category: params.category,
    postDate: params.postDate,
    targetSubType: 'CONTENT_IMAGE',
    existingFolderIds: params.existingFolderIds,
  });

  const baseName = params.title ? `${params.title.trim().replace(/[/\\?%*:|"<>]/g, '_')}_${Date.now()}` : `img_${Date.now()}`;
  const filename = `${baseName}_${file.name}`;
  const folderId = folderRes.contentImageFolderId || folderRes.folderId;

  const sessionRes = await fetchAuthenticatedApi('/api/drive-action', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      action: 'UPLOAD_SESSION',
      folderId,
      filename,
      contentType: file.type,
      fileSize: file.size,
      origin: window.location.origin,
    }),
    signal,
  });

  if (!sessionRes.ok) {
    const errData = await sessionRes.json().catch(() => ({}));
    throw new Error(`본문 이미지 업로드 세션 생성 실패: ${errData.error || sessionRes.statusText}`);
  }

  const { uploadUrl } = await sessionRes.json();
  const directResult = await uploadDirectlyToGoogle(uploadUrl, file, folderId, onProgress, signal);

  const fileId = directResult.id;
  const url = fileId && fileId !== 'done' ? getDriveFileStreamUrl(fileId, false) : directResult.webViewLink;

  return {
    url,
    driveFileId: fileId,
    driveFolders: folderRes.driveFolders,
  };
};



