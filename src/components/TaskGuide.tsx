import React, { useState, useEffect, useRef } from 'react';
import { 
  uploadFileToDrive, 
  deleteFileFromDrive, 
  deleteFolderFromDrive, 
  uploadMarkdownImageToDrive, 
  uploadGuideContentImageToDrive,
  extractDriveImageIds, 
  cleanupMarkdownImages, 
  getDriveFileStreamUrl,
  ensureGuidePostFolder,
  getYYMMDD
} from '../services/googleApiService';
import { downloadAuthenticatedDriveFile } from '../utils/apiAuthClient';
import { openDocumentListPreview, toPreviewItemFromFile } from '../utils/documentPreviewSort';
import { AuthDriveImage } from './common/AuthDriveImage';
import { 
  collection, 
  onSnapshot, 
  query, 
  where, 
  orderBy, 
  addDoc, 
  updateDoc, 
  deleteDoc, 
  doc 
} from 'firebase/firestore';
import { 
  Plus, 
  Search, 
  FileText, 
  X, 
  Save, 
  Trash2, 
  ChevronRight, 
  ChevronLeft,
  Paperclip, 
  Download,
  Edit3,
  MessageCircle,
  Heart,
  Smile,
  MoreVertical,
  User,
  Clock,
  ExternalLink,
  FolderOpen
} from 'lucide-react';
import { motion, AnimatePresence } from 'motion/react';
import { db, handleFirestoreError, OperationType } from '../firebase';
import { GuidePost, UserProfile, GuideComment, GuideDriveFolders, GuideAttachment } from '../types';
import { formatDate, formatDateTime, cn, escapeMarkdownLists } from '../lib/utils';
import ConfirmModal from './ConfirmModal';
import Toast from './Toast';
import ImageViewerModal from './ImageViewerModal';
import MarkdownInput from './MarkdownInput';
import Markdown from 'react-markdown';
import remarkBreaks from 'remark-breaks';
import remarkGfm from 'remark-gfm';
import { can } from '../utils/menuPermissionUtils';

interface TaskGuideProps {
  profile: UserProfile;
  initialCategory?: string;
}

const CATEGORY_LABELS: Record<string, string> = {
  visa: '출입국(VISA)',
  permit: '인허가',
  corp: '기업인증',
  land: '토지보상',
  etc: '기타'
};

const CATEGORY_COLORS: Record<string, string> = {
  visa: 'bg-blue-50 text-blue-600 dark:bg-blue-900/20 dark:text-blue-400 border-blue-100 dark:border-blue-800',
  permit: 'bg-emerald-50 text-emerald-600 dark:bg-emerald-900/20 dark:text-emerald-400 border-emerald-100 dark:border-emerald-800',
  corp: 'bg-purple-50 text-purple-600 dark:bg-purple-900/20 dark:text-purple-400 border-purple-100 dark:border-purple-800',
  land: 'bg-orange-50 text-orange-600 dark:bg-orange-900/20 dark:text-orange-400 border-orange-100 dark:border-orange-800',
  etc: 'bg-neutral-50 text-neutral-600 dark:bg-neutral-800 dark:text-neutral-400 border-neutral-100 dark:border-neutral-700'
};

export default function TaskGuide({ profile, initialCategory = 'all' }: TaskGuideProps) {
  const canCreateGuide = can(profile, 'task-guide', 'create');
  const canEditGuide = can(profile, 'task-guide', 'edit');
  const canDeleteGuide = can(profile, 'task-guide', 'delete');
  const canExportGuide = can(profile, 'task-guide', 'export');
  const [posts, setPosts] = useState<GuidePost[]>([]);
  const [searchTerm, setSearchTerm] = useState('');
  const [filterCategory, setFilterCategory] = useState<string>(initialCategory);
  const [isModalOpen, setIsModalOpen] = useState(false);
  const [isEditMode, setIsEditMode] = useState(false);
  const [selectedPost, setSelectedPost] = useState<GuidePost | null>(null);
  const [deleteConfirmId, setDeleteConfirmId] = useState<string | null>(null);
  const [commentDeleteId, setCommentDeleteId] = useState<{postId: string, commentId: string} | null>(null);
  const [isSaving, setIsSaving] = useState(false);
  const [isDeleting, setIsDeleting] = useState(false);
  const [toast, setToast] = useState<{ message: string, type: 'success' | 'error' | 'info' } | null>(null);
  const [isUploading, setIsUploading] = useState(false);
  const [uploadProgress, setUploadProgress] = useState(0);
  const uploadAbortControllerRef = useRef<AbortController | null>(null);

  const cancelUpload = () => {
    if (uploadAbortControllerRef.current) {
      uploadAbortControllerRef.current.abort();
      uploadAbortControllerRef.current = null;
      setIsUploading(false);
      setUploadProgress(0);
      setToast({ message: '업로드가 취소되었습니다.', type: 'info' });
    }
  };
  const [newComment, setNewComment] = useState('');
  const [editingCommentId, setEditingCommentId] = useState<string | null>(null);
  const [editingCommentText, setEditingCommentText] = useState('');
  const [selectedImage, setSelectedImage] = useState<{src: string, index: number, images: string[]} | null>(null);

  const [formData, setFormData] = useState<Partial<GuidePost>>({
    category: 'visa',
    title: '',
    content: '',
    attachments: [],
    driveFolders: undefined
  });

  useEffect(() => {
    if (initialCategory) {
      setFilterCategory(initialCategory);
    }
  }, [initialCategory]);

  useEffect(() => {
    const q = query(
      collection(db, 'guide_posts'), 
      orderBy('createdAt', 'desc')
    );
    const unsubscribe = onSnapshot(q, (snap) => {
      setPosts(snap.docs.map(doc => ({ id: doc.id, ...doc.data() } as GuidePost)));
    }, (err) => handleFirestoreError(err, OperationType.LIST, 'guide_posts'));
    return () => unsubscribe();
  }, []);

  const filteredPosts = posts.filter(post => {
    const matchesSearch = post.title.toLowerCase().includes(searchTerm.toLowerCase()) || 
                         post.content.toLowerCase().includes(searchTerm.toLowerCase());
    const matchesCategory = filterCategory === 'all' || post.category === filterCategory;
    return matchesSearch && matchesCategory;
  });

  const handleOpenModal = (post?: GuidePost) => {
    if (post) {
      setSelectedPost(post);
      setFormData(post);
      setIsEditMode(false);
    } else {
      if (!canCreateGuide) {
        setToast({ message: '게시글 등록 권한이 없습니다.', type: 'error' });
        return;
      }
      setSelectedPost(null);
      setFormData({
        category: 'visa',
        title: '',
        content: '',
        attachments: [],
        driveFolders: undefined
      });
      setIsEditMode(true);
    }
    setIsModalOpen(true);
  };

  const handleFileUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;

    // Reset input value so re-selecting same file triggers onChange
    e.target.value = '';

    // Size limit check (1GB)
    const MAX_SIZE = 1000 * 1024 * 1024;
    if (file.size > MAX_SIZE) {
      setToast({ message: `파일 크기가 너무 큽니다. (최대 1GB 지원. 현재: ${(file.size / (1024 * 1024)).toFixed(1)}MB)`, type: 'error' });
      return;
    }

    if (!formData.title?.trim()) {
      setToast({ message: '파일을 첨부하기 전에 먼저 제목을 입력해주세요.', type: 'error' });
      return;
    }

    setIsUploading(true);
    setUploadProgress(0);
    const abortController = new AbortController();
    uploadAbortControllerRef.current = abortController;
    try {
      const postDate = formData.createdAt || selectedPost?.createdAt || new Date();
      const folderRes = await ensureGuidePostFolder({
        title: formData.title.trim(),
        category: formData.category || 'etc',
        postDate,
        targetSubType: 'ATTACHMENT',
        existingFolderIds: formData.driveFolders || selectedPost?.driveFolders
      });
      
      const driveFile = await uploadFileToDrive(
        file, 
        '업무톡톡', 
        folderRes.categoryName || '기타', 
        (progress) => {
          setUploadProgress(progress);
        }, 
        abortController.signal,
        folderRes.postFolderName,
        folderRes.attachmentFolderId || folderRes.folderId
      );
      
      const newAttachment: GuideAttachment = {
        name: file.name,
        size: file.size,
        type: file.type,
        data: driveFile.webViewLink,
        driveFileId: driveFile.id,
        driveFolderId: folderRes.attachmentFolderId || folderRes.folderId,
        webViewLink: driveFile.webViewLink
      };
      setFormData(prev => ({
        ...prev,
        attachments: [...(prev.attachments || []), newAttachment],
        driveFolders: folderRes.driveFolders,
        driveFolderId: folderRes.postFolderId
      }));
      setToast({ message: '파일이 구글 드라이브(업무톡톡/첨부파일)에 업로드되었습니다.', type: 'success' });
    } catch (error: any) {
      if (error.message === 'Upload cancelled') {
        return;
      }
      console.error('Error uploading file to Drive:', error);
      setToast({ message: error?.message || '파일 업로드 중 오류가 발생했습니다.', type: 'error' });
    } finally {
      setIsUploading(false);
      setUploadProgress(0);
    }
  };

  const handleFileDelete = async (index: number) => {
    const fileToDel = formData.attachments?.[index];
    if (fileToDel && fileToDel.driveFileId) {
      try {
        await deleteFileFromDrive(fileToDel.driveFileId);
      } catch (err) {
        console.error('Error deleting file from drive:', err);
      }
    }
    setFormData(prev => ({
      ...prev,
      attachments: (prev.attachments || []).filter((_, i) => i !== index)
    }));
  };

  const handleFileDownload = async (
    file: GuideAttachment,
    forceDownload = false,
    sourceList?: GuideAttachment[],
    targetIndex?: number
  ) => {
    if (!forceDownload) {
      const list = sourceList && sourceList.length > 0 ? sourceList : [file];
      const previewItems = list.map((att) =>
        toPreviewItemFromFile(att, {
          name: att.name,
          mimeType: att.type,
          driveFileId: att.driveFileId || undefined,
          url: att.driveFileId
            ? undefined
            : att.webViewLink || att.data || undefined,
          fallbackUrl: att.webViewLink || undefined,
        })
      );
      const validIndexMap: number[] = [];
      const filteredItems = previewItems.filter((item, idx) => {
        const ok = Boolean(item.driveFileId || item.url || item.blob);
        if (ok) validIndexMap.push(idx);
        return ok;
      });
      if (filteredItems.length > 0) {
        const rawIdx =
          typeof targetIndex === 'number'
            ? targetIndex
            : Math.max(0, list.indexOf(file));
        const mappedIdx = validIndexMap.indexOf(rawIdx);
        openDocumentListPreview(filteredItems, mappedIdx >= 0 ? mappedIdx : 0);
        return;
      }
    }
    
    if (forceDownload && !canExportGuide) {
      setToast({ message: '파일 다운로드 권한이 없습니다.', type: 'error' });
      return;
    }

    if (file.driveFileId) {
      await downloadAuthenticatedDriveFile(file.driveFileId, file.name, file.webViewLink);
      return;
    }

    if (file.data) {
      const link = document.createElement('a');
      link.href = file.data;
      link.download = file.name;
      document.body.appendChild(link);
      link.click();
      document.body.removeChild(link);
    }
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (selectedPost ? !canEdit(selectedPost) : !canCreateGuide) {
      setToast({ message: selectedPost ? '게시글 수정 권한이 없습니다.' : '게시글 등록 권한이 없습니다.', type: 'error' });
      return;
    }
    if (isSaving) return;

    if (isUploading) {
      setToast({ message: '파일 업로드가 진행 중입니다. 완료 후 저장해주세요.', type: 'info' });
      return;
    }

    if (!formData.title?.trim() || !formData.content?.trim()) {
      setToast({ message: '제목과 내용을 입력해주세요.', type: 'error' });
      return;
    }

    setIsSaving(true);
    try {
      if (selectedPost) {
        let updatedDriveFolders = formData.driveFolders || selectedPost.driveFolders;

        // If post has an existing Drive folder, sync rename or category move if title/category changed
        if (selectedPost.driveFolders?.postFolderId || selectedPost.driveFolderId) {
          try {
            const folderSyncRes = await ensureGuidePostFolder({
              title: formData.title!.trim(),
              category: formData.category || 'etc',
              postDate: selectedPost.createdAt,
              targetSubType: 'ALL',
              existingFolderIds: formData.driveFolders || selectedPost.driveFolders || {
                postFolderId: selectedPost.driveFolderId
              }
            });
            if (folderSyncRes?.driveFolders) {
              updatedDriveFolders = folderSyncRes.driveFolders;
            }
          } catch (syncErr) {
            console.warn('Folder sync on post update warning:', syncErr);
          }
        }

        const oldImageIds = extractDriveImageIds(selectedPost.content);
        const newImageIds = extractDriveImageIds(formData.content || '');
        const deletedImageIds = oldImageIds.filter(id => !newImageIds.includes(id));
        if (deletedImageIds.length > 0) {
          for (const imgId of deletedImageIds) {
            try { await deleteFileFromDrive(imgId); } catch (e) {}
          }
        }

        const categoryName = CATEGORY_LABELS[formData.category || 'etc'] || formData.category || '기타';

        await updateDoc(doc(db, 'guide_posts', selectedPost.id), {
          ...formData,
          category: formData.category || 'etc',
          categoryName,
          driveFolders: updatedDriveFolders || null,
          driveFolderId: updatedDriveFolders?.postFolderId || selectedPost.driveFolderId || null,
          updatedAt: new Date().toISOString()
        });
        setToast({ message: '게시글이 수정되었습니다.', type: 'success' });
      } else {
        const categoryName = CATEGORY_LABELS[formData.category || 'etc'] || formData.category || '기타';
        await addDoc(collection(db, 'guide_posts'), {
          ...formData,
          category: formData.category || 'etc',
          categoryName,
          createdById: profile.uid,
          createdByName: profile.displayName,
          authorPhoto: profile.photoURL || '',
          createdAt: new Date().toISOString(),
          comments: []
        });
        setToast({ message: '게시글이 등록되었습니다.', type: 'success' });
      }
      setIsModalOpen(false);
    } catch (error) {
      console.error('Error saving post:', error);
      setToast({ message: '저장 중 오류가 발생했습니다.', type: 'error' });
    } finally {
      setIsSaving(false);
    }
  };

  const handleDelete = async () => {
    if (!deleteConfirmId || isDeleting) return;
    const targetPost = posts.find(p => p.id === deleteConfirmId);
    if (!targetPost || !canDelete(targetPost)) {
      setToast({ message: '게시글 삭제 권한이 없습니다.', type: 'error' });
      setDeleteConfirmId(null);
      return;
    }
    setIsDeleting(true);
    try {
      const postToDel = posts.find(p => p.id === deleteConfirmId);
      if (postToDel) {
        // If post has a postFolderId, delete that post folder directly from Drive
        const postFolderId = postToDel.driveFolders?.postFolderId || postToDel.driveFolderId;
        if (postFolderId) {
          try {
            await deleteFolderFromDrive(postFolderId);
          } catch (delErr) {
            console.warn('Error deleting post folder from drive:', delErr);
          }
        } else if (postToDel.attachments && postToDel.attachments.length > 0) {
          // Fallback for legacy attachments
          for (const attachment of postToDel.attachments) {
            if (attachment.driveFileId) {
              try { await deleteFileFromDrive(attachment.driveFileId); } catch(e) {}
            }
          }
        }

        const markdownImageIds = extractDriveImageIds(postToDel.content);
        if (markdownImageIds.length > 0 && !postFolderId) {
          for (const imgId of markdownImageIds) {
            try { await deleteFileFromDrive(imgId); } catch (e) {}
          }
        }
      }
      
      await deleteDoc(doc(db, 'guide_posts', deleteConfirmId));
      setToast({ message: '게시글이 삭제되었습니다.', type: 'success' });
      setDeleteConfirmId(null);
      setIsModalOpen(false);
    } catch (error) {
      console.error('Error deleting post:', error);
      setToast({ message: '삭제 중 오류가 발생했습니다.', type: 'error' });
    } finally {
      setIsDeleting(false);
    }
  };

  const handleAddComment = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!canCreateGuide) {
      setToast({ message: '댓글 등록 권한이 없습니다.', type: 'error' });
      return;
    }
    if (!selectedPost || !newComment.trim()) return;

    const comment: GuideComment = {
      id: Math.random().toString(36).substr(2, 9),
      authorId: profile.uid,
      authorName: profile.displayName,
      authorPhoto: profile.photoURL || '',
      content: newComment,
      createdAt: new Date().toISOString()
    };

    try {
      const updatedComments = [...(selectedPost.comments || []), comment];
      await updateDoc(doc(db, 'guide_posts', selectedPost.id), {
        comments: updatedComments
      });
      setNewComment('');
      // Update local state for immediate UI feedback
      setSelectedPost({ ...selectedPost, comments: updatedComments });
    } catch (error) {
      console.error('Error adding comment:', error);
    }
  };

  const handleUpdateComment = async (commentId: string) => {
    if (!canEditGuide) return;
    if (!selectedPost || !editingCommentText.trim()) return;

    const currentComments = selectedPost.comments || [];
    const commentIdx = currentComments.findIndex(c => c.id === commentId);
    if (commentIdx < 0 || currentComments[commentIdx].authorId !== profile.uid) {
      setToast({ message: '본인이 작성한 댓글만 수정할 수 있습니다.', type: 'error' });
      return;
    }

    const updatedComments = currentComments.map((c, idx) =>
      idx === commentIdx ? { ...c, content: editingCommentText, updatedAt: new Date().toISOString() } : c
    );

    try {
      await updateDoc(doc(db, 'guide_posts', selectedPost.id), {
        comments: updatedComments,
        lastCommentIndex: commentIdx
      });
      setEditingCommentId(null);
      setSelectedPost({ ...selectedPost, comments: updatedComments });
    } catch (error) {
      console.error('Error updating comment:', error);
    }
  };

  const handleDeleteComment = async () => {
    if (!canDeleteGuide) {
      setCommentDeleteId(null);
      return;
    }
    if (!commentDeleteId) return;
    const { postId, commentId } = commentDeleteId;
    const post = posts.find(p => p.id === postId);
    if (!post) return;

    const currentComments = post.comments || [];
    const commentIdx = currentComments.findIndex(c => c.id === commentId);
    if (commentIdx < 0) {
      setCommentDeleteId(null);
      return;
    }
    const targetComment = currentComments[commentIdx];
    const canRemove =
      profile.role === 'admin' ||
      profile.role === 'manager' ||
      targetComment.authorId === profile.uid;
    if (!canRemove) {
      setToast({ message: '본인이 작성한 댓글만 삭제할 수 있습니다.', type: 'error' });
      setCommentDeleteId(null);
      return;
    }

    const updatedComments = currentComments.filter((_, idx) => idx !== commentIdx);

    try {
      await updateDoc(doc(db, 'guide_posts', postId), {
        comments: updatedComments,
        lastCommentIndex: commentIdx
      });
      setCommentDeleteId(null);
      if (selectedPost?.id === postId) {
        setSelectedPost({ ...selectedPost, comments: updatedComments });
      }
    } catch (error) {
      console.error('Error deleting comment:', error);
    }
  };

  const canEdit = (post: GuidePost) => {
    return canEditGuide && (profile.role === 'admin' || profile.role === 'manager' || profile.uid === post.createdById);
  };

  const canDelete = (post: GuidePost) => {
    return canDeleteGuide && (profile.role === 'admin' || profile.role === 'manager' || profile.uid === post.createdById);
  };

  const stripMarkdown = (text: string) => {
    if (!text) return '';
    return text
      .replace(/!\[.*?\]\(.*?\)/g, '') // Remove images
      .replace(/\[(.*?)\]\(.*?\)/g, '$1') // Remove links
      .replace(/(\*\*|__)(.*?)\1/g, '$2') // Remove bold
      .replace(/(\*|_)(.*?)\1/g, '$2') // Remove italic
      .replace(/^#+\s+/gm, '') // Remove headers
      .replace(/^>\s+/gm, '') // Remove blockquotes
      .replace(/`(.*?)`/g, '$1') // Remove inline code
      .replace(/```[\s\S]*?```/g, '') // Remove code blocks
      .replace(/~~(.*?)~~/g, '$1') // Remove strikethrough
      .trim();
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-col md:flex-row md:items-center justify-between gap-4">
        <div className="flex items-center gap-3">
          <div className="p-3 bg-blue-100 dark:bg-blue-900/30 text-blue-600 dark:text-blue-400 rounded-2xl">
            <FileText size={24} />
          </div>
          <div>
            <h2 className="text-2xl font-bold dark:text-white">업무톡톡</h2>
            <p className="text-sm text-neutral-500 dark:text-neutral-400">전체 업무 가이드와 정보를 공유하는 통합 게시판입니다.</p>
          </div>
        </div>
        {canCreateGuide && (
          <button
            type="button"
            onClick={() => handleOpenModal()}
            title="글쓰기"
            aria-label="글쓰기"
            className="flex items-center justify-center p-2.5 bg-blue-600 text-white rounded-xl hover:bg-blue-700 transition-colors shadow-sm cursor-pointer shrink-0"
          >
            <Plus size={20} />
          </button>
        )}
      </div>

      <div className="flex flex-col md:flex-row gap-3">
        <select 
          value={filterCategory}
          onChange={(e) => setFilterCategory(e.target.value)}
          className="px-4 py-4 bg-white dark:bg-neutral-900 border border-neutral-200 dark:border-neutral-800 rounded-2xl focus:ring-2 focus:ring-blue-500 outline-none transition-all dark:text-white shadow-sm font-bold min-w-[150px]"
        >
          <option value="all">전체 유형</option>
          {Object.entries(CATEGORY_LABELS).map(([key, label], idx) => (
            <option key={`cat-opt-${key}-${idx}`} value={key}>{label}</option>
          ))}
        </select>
        <div className="relative flex-1">
          <Search className="absolute left-4 top-1/2 -translate-y-1/2 text-neutral-400" size={20} />
          <input 
            type="text" 
            placeholder="제목이나 내용으로 검색..." 
            className="w-full pl-12 pr-4 py-4 bg-white dark:bg-neutral-900 border border-neutral-200 dark:border-neutral-800 rounded-2xl focus:ring-2 focus:ring-blue-500 outline-none transition-all dark:text-white shadow-sm"
            value={searchTerm}
            onChange={(e) => setSearchTerm(e.target.value)}
          />
        </div>
      </div>

      <div className="grid grid-cols-1 gap-4">
        {filteredPosts.length > 0 ? (
          filteredPosts.map((post, pIdx) => (
            <motion.div 
              key={post.id ? `post-${post.id}-${pIdx}` : `post-${pIdx}`}
              initial={{ opacity: 0, y: 10 }}
              animate={{ opacity: 1, y: 0 }}
              className="bg-white dark:bg-neutral-900 p-6 rounded-2xl border border-neutral-200 dark:border-neutral-800 shadow-sm hover:border-blue-300 dark:hover:border-blue-700 transition-all group cursor-pointer"
              onClick={() => handleOpenModal(post)}
            >
              <div className="flex items-start justify-between gap-4">
                <div className="flex-1">
                  <div className="flex items-center gap-2 mb-3">
                    <span className={cn(
                      "text-[10px] font-bold px-2 py-0.5 rounded border uppercase tracking-wider",
                      CATEGORY_COLORS[post.category]
                    )}>
                      {CATEGORY_LABELS[post.category]}
                    </span>
                    <span className="text-xs text-neutral-400 flex items-center gap-1">
                      <Clock size={12} />
                      {formatDateTime(post.createdAt)}
                      {post.updatedAt && (
                        <span className="text-[10px] text-blue-500 font-medium ml-1">
                          (수정됨: {formatDateTime(post.updatedAt)})
                        </span>
                      )}
                    </span>
                  </div>
                  <h3 className="text-lg font-bold mb-2 dark:text-white group-hover:text-blue-600 dark:group-hover:text-blue-400 transition-colors">{post.title}</h3>
                  <p className="text-sm text-neutral-600 dark:text-neutral-400 line-clamp-2 whitespace-pre-wrap mb-4">{stripMarkdown(post.content)}</p>
                  
                  <div className="flex items-center gap-4 text-xs text-neutral-400">
                    <div className="flex items-center gap-1">
                      <MessageCircle size={14} />
                      <span>{post.comments?.length || 0}</span>
                    </div>
                    {post.attachments && post.attachments.length > 0 && (
                      <div className="flex items-center gap-1">
                        <Paperclip size={14} />
                        <span>{post.attachments.length}</span>
                      </div>
                    )}
                  </div>
                </div>
                <div className="flex items-center gap-3">
                  <div className="text-right">
                    <p className="text-xs font-bold dark:text-white">{post.createdByName}</p>
                    <p className="text-[10px] text-neutral-400">작성자</p>
                  </div>
                  {post.authorPhoto ? (
                    <img src={post.authorPhoto || undefined} alt="" className="w-10 h-10 rounded-full object-cover border-2 border-white dark:border-neutral-800 shadow-sm" referrerPolicy="no-referrer" />
                  ) : (
                    <div className="w-10 h-10 rounded-full bg-neutral-100 dark:bg-neutral-800 flex items-center justify-center text-neutral-400">
                      <User size={20} />
                    </div>
                  )}
                </div>
              </div>
            </motion.div>
          ))
        ) : (
          <div className="text-center py-20 bg-white dark:bg-neutral-900 rounded-2xl border border-dashed border-neutral-200 dark:border-neutral-800">
            <FileText size={48} className="mx-auto text-neutral-200 dark:text-neutral-800 mb-4" />
            <p className="text-neutral-400">등록된 게시글이 없습니다.</p>
          </div>
        )}
      </div>

      {/* Detail/Edit Modal */}
      <AnimatePresence>
        {isModalOpen && (
          <div className="fixed inset-0 z-[60] flex items-center justify-center p-4">
            <motion.div 
              initial={{ opacity: 0 }}
              animate={{ opacity: 1 }}
              exit={{ opacity: 0 }}
              className="fixed inset-0 bg-black/60 backdrop-blur-sm"
              onClick={() => setIsModalOpen(false)}
            />
            <motion.div 
              initial={{ opacity: 0, scale: 0.95, y: 20 }}
              animate={{ opacity: 1, scale: 1, y: 0 }}
              exit={{ opacity: 0, scale: 0.95, y: 20 }}
              className="relative w-full max-w-4xl bg-white dark:bg-neutral-900 rounded-3xl shadow-2xl overflow-hidden flex flex-col max-h-[90vh]"
            >
              <div className="p-6 border-b border-neutral-100 dark:border-neutral-800 flex items-center justify-between shrink-0">
                <div className="flex items-center gap-3">
                  <span className={cn(
                    "text-[10px] font-bold px-2 py-0.5 rounded border uppercase tracking-wider",
                    CATEGORY_COLORS[formData.category as keyof typeof CATEGORY_COLORS]
                  )}>
                    {CATEGORY_LABELS[formData.category as keyof typeof CATEGORY_LABELS]}
                  </span>
                  <h3 className="text-xl font-bold dark:text-white">
                    {isEditMode ? (selectedPost ? '게시글 수정' : '새 게시글 작성') : '게시글 상세'}
                  </h3>
                </div>
                <div className="flex items-center gap-2">
                  {!isEditMode && selectedPost && (canEdit(selectedPost) || canDelete(selectedPost)) && (
                    <>
                      {canEdit(selectedPost) && (
                        <button 
                          onClick={() => setIsEditMode(true)}
                          className="p-2 hover:bg-blue-50 dark:hover:bg-blue-900/20 text-blue-600 dark:text-blue-400 rounded-xl transition-colors"
                          title="수정"
                        >
                          <Edit3 size={20} />
                        </button>
                      )}
                      {canDelete(selectedPost) && (
                        <button 
                          onClick={() => setDeleteConfirmId(selectedPost.id)}
                          className="p-2 hover:bg-red-50 dark:hover:bg-red-900/20 text-red-600 dark:text-red-400 rounded-xl transition-colors"
                          title="삭제"
                        >
                          <Trash2 size={20} />
                        </button>
                      )}
                    </>
                  )}
                  <button onClick={() => setIsModalOpen(false)} className="p-2 hover:bg-neutral-100 dark:hover:bg-neutral-800 rounded-xl transition-colors">
                    <X size={20} className="text-neutral-400" />
                  </button>
                </div>
              </div>

              <div className="flex-1 overflow-y-auto p-6 space-y-8 custom-scrollbar">
                {isEditMode ? (
                  <form id="guide-form" onSubmit={handleSubmit} className="space-y-6">
                    <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                      <div className="space-y-1">
                        <label className="text-xs font-bold text-neutral-500 dark:text-neutral-400">유형</label>
                        <select 
                          required
                          className="w-full p-4 bg-neutral-50 dark:bg-neutral-800 border-none rounded-2xl focus:ring-2 focus:ring-blue-500 outline-none dark:text-white font-bold"
                          value={formData.category}
                          onChange={(e) => setFormData({ ...formData, category: e.target.value as any })}
                        >
                          {Object.entries(CATEGORY_LABELS).map(([key, label], idx) => (
                            <option key={`form-cat-${key}-${idx}`} value={key}>{label}</option>
                          ))}
                        </select>
                      </div>
                      <div className="space-y-1">
                        <label className="text-xs font-bold text-neutral-500 dark:text-neutral-400">제목</label>
                        <input 
                          required
                          type="text" 
                          className="w-full p-4 bg-neutral-50 dark:bg-neutral-800 border-none rounded-2xl focus:ring-2 focus:ring-blue-500 outline-none dark:text-white"
                          placeholder="제목을 입력하세요"
                          value={formData.title}
                          onChange={(e) => setFormData({ ...formData, title: e.target.value })}
                        />
                      </div>
                    </div>
                    <div className="space-y-1">
                      <label className="text-xs font-bold text-neutral-500 dark:text-neutral-400">내용</label>
                      <MarkdownInput
                        className="w-full bg-neutral-50 dark:bg-neutral-800 border-none rounded-2xl overflow-hidden focus-within:ring-2 focus-within:ring-blue-500 min-h-[300px]"
                        placeholder="내용을 입력하세요..."
                        value={formData.content || ''}
                        onChange={(val) => setFormData({ ...formData, content: val })}
                        minHeight="300px"
                        title={formData.title}
                        hidePreview
                        onImageAdd={async (file) => {
                          if (!formData.title?.trim()) {
                            setToast({ message: '파일을 첨부하기 전에 먼저 제목을 입력해주세요.', type: 'error' });
                            setIsUploading(false);
                            throw new Error('Title required');
                          }
                          const postDate = formData.createdAt || selectedPost?.createdAt || new Date();
                          const result = await uploadGuideContentImageToDrive(
                            file,
                            {
                              title: formData.title.trim(),
                              category: formData.category || 'etc',
                              postDate,
                              existingFolderIds: formData.driveFolders || selectedPost?.driveFolders
                            }
                          );
                          if (result.driveFolders) {
                            setFormData(prev => ({
                              ...prev,
                              driveFolders: result.driveFolders,
                              driveFolderId: result.driveFolders.postFolderId
                            }));
                          }
                          return result.url || '';
                        }}
                      />
                    </div>
                    
                    <div className="space-y-2">
                      <div className="flex items-center justify-between">
                        <label className="text-xs font-bold text-neutral-500 dark:text-neutral-400">첨부파일 (구글 드라이브 보관 · 최대 1GB)</label>
                        <label
                          title="파일 추가"
                          aria-label="파일 추가"
                          className="flex items-center justify-center p-1.5 bg-blue-600 text-white rounded-lg hover:bg-blue-700 transition-colors shadow-sm cursor-pointer shrink-0"
                        >
                          <Plus size={14} />
                          <input type="file" className="hidden" onChange={handleFileUpload} disabled={isUploading} />
                        </label>
                      </div>
                      <div className="grid grid-cols-1 md:grid-cols-2 gap-2">
                        {isUploading && (
                          <div className="col-span-2 space-y-1.5 p-3 bg-blue-50/50 dark:bg-blue-900/10 border border-blue-100 dark:border-blue-900/30 rounded-xl">
                            <div className="flex justify-between text-xs font-semibold text-blue-600 dark:text-blue-400">
                              <span className="flex items-center gap-1">
                                파일 업로드 중... 
                                <button type="button" onClick={cancelUpload} className="text-neutral-400 hover:text-red-500 transition-colors ml-1" title="업로드 취소">
                                  <X size={14} />
                                </button>
                              </span>
                              <span>{Math.round(uploadProgress)}%</span>
                            </div>
                            <div className="w-full h-2 bg-blue-100 dark:bg-blue-900/50 rounded-full overflow-hidden">
                              <div 
                                className="h-full bg-blue-500 transition-all duration-300 ease-out" 
                                style={{ width: `${uploadProgress}%` }}
                              />
                            </div>
                          </div>
                        )}
                        {formData.attachments?.map((file, index) => (
                          <div key={index} className="flex items-center justify-between p-3 bg-neutral-50 dark:bg-neutral-800 rounded-xl border border-neutral-100 dark:border-neutral-700">
                            <div className="flex items-center gap-3 overflow-hidden">
                              <FileText size={16} className="text-neutral-400 shrink-0" />
                              <span className="text-sm font-medium truncate dark:text-white cursor-pointer hover:text-blue-500 transition-colors" onClick={() => handleFileDownload(file, false, formData.attachments, index)}>{file.name}</span>
                            </div>
                            <div className="flex items-center gap-1">
                              {canExportGuide && (
                                <button type="button" onClick={() => handleFileDownload(file, true)} className="p-1 hover:bg-white dark:hover:bg-neutral-700 rounded-lg text-neutral-400 hover:text-blue-500 transition-all">
                                  <Download size={14} />
                                </button>
                              )}
                              <button type="button" onClick={() => handleFileDelete(index)} className="p-1 hover:bg-white dark:hover:bg-neutral-700 rounded-lg text-neutral-400 hover:text-red-500 transition-all">
                                <Trash2 size={14} />
                              </button>
                            </div>
                          </div>
                        ))}
                      </div>
                    </div>
                  </form>
                ) : (
                  <div className="space-y-8">
                    <div className="space-y-4">
                      <div className="flex items-start justify-between gap-4">
                        <h2 className="text-3xl font-bold dark:text-white flex-1">{selectedPost?.title}</h2>
                        <div className="flex items-center gap-3 shrink-0">
                          <div className="text-right">
                            <p className="text-sm font-bold dark:text-white">{selectedPost?.createdByName}</p>
                            <p className="text-[10px] text-neutral-500">
                              {formatDateTime(selectedPost?.createdAt || '')}
                              {selectedPost?.updatedAt && (
                                <span className="text-[10px] text-blue-500 font-medium block">
                                  (수정됨: {formatDateTime(selectedPost.updatedAt)})
                                </span>
                              )}
                            </p>
                          </div>
                          {selectedPost?.authorPhoto ? (
                            <img src={selectedPost.authorPhoto || undefined} alt="" className="w-10 h-10 rounded-full object-cover border border-neutral-200 dark:border-neutral-700" referrerPolicy="no-referrer" />
                          ) : (
                            <div className="w-10 h-10 rounded-full bg-neutral-100 dark:bg-neutral-800 flex items-center justify-center text-neutral-400">
                              <User size={20} />
                            </div>
                          )}
                        </div>
                      </div>
                      
                      <div className="text-neutral-700 dark:text-neutral-300 leading-relaxed text-lg min-h-[200px] py-4">
                        <div className="prose dark:prose-invert max-w-none prose-sm sm:prose-base prose-img:rounded-xl prose-img:border prose-img:border-neutral-200 dark:prose-img:border-neutral-800">
                          <Markdown 
                            remarkPlugins={[[remarkGfm, { singleTilde: false }], remarkBreaks]}
                            components={{
                              img: ({node, ...props}) => props.src ? (
                                <AuthDriveImage 
                                  {...props} 
                                  src={props.src} 
                                  referrerPolicy="no-referrer" 
                                  className="cursor-pointer hover:opacity-90 transition-opacity"
                                  onClick={(e) => {
                                    const markdownContainer = e.currentTarget.closest('.prose');
                                    const allImages = Array.from(markdownContainer?.querySelectorAll('img') || []).map(img => img.src);
                                    const src = e.currentTarget.src || props.src || '';
                                    const index = allImages.indexOf(src);
                                    setSelectedImage({
                                      src,
                                      index: Math.max(0, index),
                                      images: allImages.length > 0 ? allImages : [src]
                                    });
                                  }}
                                />
                              ) : null,
                              a: ({node, ...props}) => (
                                <a 
                                  {...props} 
                                  target="_blank" 
                                  rel="noopener noreferrer" 
                                  className="text-gray-500 dark:text-gray-400 font-bold no-underline hover:text-black dark:hover:text-white transition-all"
                                />
                              )
                            }}
                          >
                            {escapeMarkdownLists(selectedPost?.content || '')}
                          </Markdown>
                        </div>
                      </div>

                      {/* Media Display */}
                      {selectedPost?.attachments && selectedPost.attachments.some(f => f.type.startsWith('image/') || f.type.startsWith('video/')) && (
                        <div className="space-y-4 mb-6">
                          {selectedPost.attachments.filter(f => f.type.startsWith('image/')).map((file, idx) => {
                            const imgSrc = file.driveFileId ? getDriveFileStreamUrl(file.driveFileId, false) : file.data;
                            return imgSrc ? (
                              <div 
                                key={`img-${idx}`} 
                                className="rounded-2xl overflow-hidden border border-neutral-100 dark:border-neutral-800 cursor-pointer hover:opacity-90 transition-opacity"
                                onClick={() => {
                                  if (!imgSrc) return;
                                  const imgAttachments = selectedPost.attachments
                                    ? selectedPost.attachments
                                        .filter(f => f.type.startsWith('image/'))
                                        .map(f => f.driveFileId ? getDriveFileStreamUrl(f.driveFileId, false) : f.data)
                                        .filter(Boolean) as string[]
                                    : [imgSrc];
                                  const index = imgAttachments.indexOf(imgSrc);
                                  setSelectedImage({
                                    src: imgSrc,
                                    index: Math.max(0, index),
                                    images: imgAttachments.length > 0 ? imgAttachments : [imgSrc]
                                  });
                                }}
                              >
                                <AuthDriveImage src={imgSrc} alt={file.name} className="w-full h-auto max-h-[500px] object-contain bg-neutral-50 dark:bg-neutral-900" referrerPolicy="no-referrer" />
                              </div>
                            ) : null;
                          })}
                          {selectedPost.attachments.filter(f => f.type.startsWith('video/')).map((file, idx) => (
                            file.data ? (
                              <div key={`vid-${idx}`} className="rounded-2xl overflow-hidden border border-neutral-100 dark:border-neutral-800">
                                <video src={file.data} controls className="w-full h-auto max-h-[500px] bg-black" />
                              </div>
                            ) : null
                          ))}
                        </div>
                      )}
                      
                      {selectedPost?.attachments && selectedPost.attachments.length > 0 && (
                        <div className="space-y-2">
                          <div className="flex items-center justify-between">
                            <p className="text-xs font-bold text-neutral-500">첨부파일 ({selectedPost.attachments.length})</p>
                            {(selectedPost.driveFolders?.postFolderId || selectedPost.driveFolderId) && (
                              <a
                                href={`https://drive.google.com/drive/folders/${selectedPost.driveFolders?.postFolderId || selectedPost.driveFolderId}`}
                                target="_blank"
                                rel="noopener noreferrer"
                                className="text-xs text-blue-600 dark:text-blue-400 hover:underline flex items-center gap-1 font-medium"
                              >
                                <FolderOpen size={13} />
                                드라이브 폴더 열기
                              </a>
                            )}
                          </div>
                          <div className="grid grid-cols-1 md:grid-cols-2 gap-2">
                            {selectedPost.attachments.map((file, index) => (
                              <div key={index} className="flex items-center justify-between p-3 bg-neutral-50 dark:bg-neutral-800 rounded-xl border border-neutral-100 dark:border-neutral-700">
                                <div className="flex items-center gap-3 overflow-hidden">
                                  <FileText size={16} className="text-neutral-400 shrink-0" />
                                  <span className="text-sm font-medium truncate dark:text-white cursor-pointer hover:text-blue-500 transition-colors" onClick={() => handleFileDownload(file, false, selectedPost.attachments, index)}>{file.name}</span>
                                </div>
                                {canExportGuide && (
                                  <button type="button" onClick={() => handleFileDownload(file, true)} className="p-1 hover:bg-white dark:hover:bg-neutral-700 rounded-lg text-neutral-400 hover:text-blue-500 transition-all">
                                    <Download size={14} />
                                  </button>
                                )}
                              </div>
                            ))}
                          </div>
                        </div>
                      )}
                    </div>

                    <div className="h-px bg-neutral-100 dark:bg-neutral-800" />

                    <div className="space-y-6">
                      <div className="flex items-center justify-between">
                        <div className="flex items-center gap-2 text-lg font-bold dark:text-white">
                          <MessageCircle size={20} />
                          댓글 {selectedPost?.comments?.length || 0}
                        </div>
                      </div>

                      {canCreateGuide && (
                        <form onSubmit={handleAddComment} className="flex gap-3">
                          <input 
                            type="text" 
                            placeholder="댓글을 입력하세요..." 
                            className="flex-1 p-4 bg-neutral-50 dark:bg-neutral-800 border-none rounded-2xl focus:ring-2 focus:ring-blue-500 outline-none dark:text-white"
                            value={newComment}
                            onChange={(e) => setNewComment(e.target.value)}
                          />
                          <button 
                            type="submit"
                            disabled={!newComment.trim()}
                            className="px-6 bg-blue-600 text-white font-bold rounded-2xl hover:bg-blue-700 transition-all disabled:opacity-50 disabled:cursor-not-allowed"
                          >
                            등록
                          </button>
                        </form>
                      )}

                      <div className="space-y-4">
                        {selectedPost?.comments?.map((comment, cIdx) => (
                          <div key={comment.id ? `com-${comment.id}-${cIdx}` : `com-${cIdx}`} className="flex gap-3 group">
                            {comment.authorPhoto ? (
                              <img src={comment.authorPhoto || undefined} alt="" className="w-8 h-8 rounded-full object-cover shrink-0" referrerPolicy="no-referrer" />
                            ) : (
                              <div className="w-8 h-8 rounded-full bg-neutral-100 dark:bg-neutral-800 flex items-center justify-center text-neutral-400 shrink-0">
                                <User size={16} />
                              </div>
                            )}
                            <div className="flex-1 space-y-1">
                              <div className="flex items-center justify-between">
                                <div className="flex items-center gap-2">
                                  <span className="text-sm font-bold dark:text-white">{comment.authorName}</span>
                                  <span className="text-[10px] text-neutral-400">
                                    {formatDateTime(comment.createdAt)}
                                    {comment.updatedAt && (
                                      <span className="text-[10px] text-blue-500 font-medium ml-1">
                                        (수정됨: {formatDateTime(comment.updatedAt)})
                                      </span>
                                    )}
                                  </span>
                                </div>
                                <div className="flex items-center gap-3">
                                  {(profile.role === 'admin' || profile.role === 'manager' || profile.uid === comment.authorId) && (
                                    <div className="flex items-center gap-1 opacity-0 group-hover:opacity-100 transition-opacity">
                                      {profile.uid === comment.authorId && canEditGuide && (
                                        <button 
                                          onClick={() => {
                                            setEditingCommentId(comment.id);
                                            setEditingCommentText(comment.content);
                                          }}
                                          className="p-1 hover:bg-blue-50 dark:hover:bg-blue-900/20 text-blue-600 dark:text-blue-400 rounded transition-colors"
                                        >
                                          <Edit3 size={14} />
                                        </button>
                                      )}
                                      {canDeleteGuide && (
                                        <button 
                                          onClick={() => setCommentDeleteId({ postId: selectedPost.id, commentId: comment.id })}
                                          className="p-1 hover:bg-red-50 dark:hover:bg-red-900/20 text-red-600 dark:text-red-400 rounded transition-colors"
                                        >
                                          <Trash2 size={14} />
                                        </button>
                                      )}
                                    </div>
                                  )}
                                </div>
                              </div>
                              {editingCommentId === comment.id ? (
                                <div className="flex gap-2 mt-1">
                                  <input 
                                    type="text" 
                                    className="flex-1 p-2 bg-white dark:bg-neutral-900 border border-blue-200 dark:border-blue-800 rounded-lg outline-none dark:text-white text-sm"
                                    value={editingCommentText}
                                    onChange={(e) => setEditingCommentText(e.target.value)}
                                    autoFocus
                                  />
                                  <button onClick={() => handleUpdateComment(comment.id)} className="text-xs font-bold text-blue-600">저장</button>
                                  <button onClick={() => setEditingCommentId(null)} className="text-xs font-bold text-neutral-400">취소</button>
                                </div>
                              ) : (
                                <div className="space-y-2">
                                  <p className="text-sm text-neutral-700 dark:text-neutral-300">{comment.content}</p>
                                </div>
                              )}
                            </div>
                          </div>
                        ))}
                      </div>
                    </div>
                  </div>
                )}
              </div>

              <div className="p-6 border-t border-neutral-100 dark:border-neutral-800 flex gap-3 shrink-0">
                {isEditMode ? (
                  <>
                    <button 
                      type="button"
                      onClick={() => selectedPost ? setIsEditMode(false) : setIsModalOpen(false)}
                      className="flex-1 py-4 bg-neutral-100 dark:bg-neutral-800 text-neutral-600 dark:text-neutral-400 font-bold rounded-2xl hover:bg-neutral-200 dark:hover:bg-neutral-700 transition-all"
                    >
                      취소
                    </button>
                    <button 
                      form="guide-form"
                      type="submit"
                      disabled={isSaving}
                      className="flex-1 py-4 bg-blue-600 text-white font-bold rounded-2xl hover:bg-blue-700 transition-all shadow-lg shadow-blue-200 dark:shadow-none disabled:opacity-50 disabled:cursor-not-allowed"
                    >
                      {isSaving ? '저장 중...' : '저장'}
                    </button>
                  </>
                ) : (
                  <button 
                    onClick={() => setIsModalOpen(false)}
                    className="w-full py-4 bg-neutral-100 dark:bg-neutral-800 text-neutral-600 dark:text-neutral-400 font-bold rounded-2xl hover:bg-neutral-200 dark:hover:bg-neutral-700 transition-all"
                  >
                    닫기
                  </button>
                )}
              </div>
            </motion.div>
          </div>
        )}
      </AnimatePresence>

      <ConfirmModal 
        isOpen={!!deleteConfirmId}
        onCancel={() => setDeleteConfirmId(null)}
        onConfirm={handleDelete}
        title="게시글 삭제"
        message="정말로 이 게시글을 삭제하시겠습니까? 삭제된 내용은 복구할 수 없습니다."
        confirmText="삭제"
        type="danger"
        isLoading={isDeleting}
      />

      <ConfirmModal 
        isOpen={!!commentDeleteId}
        onCancel={() => setCommentDeleteId(null)}
        onConfirm={handleDeleteComment}
        title="댓글 삭제"
        message="정말로 이 댓글을 삭제하시겠습니까?"
        confirmText="삭제"
        type="danger"
        isLoading={isDeleting}
      />

      {/* Target Image Modal */}
      <AnimatePresence>
        {selectedImage && (
          <ImageViewerModal
            selectedImage={selectedImage}
            onClose={() => setSelectedImage(null)}
            onNavigate={(newIndex) => {
              setSelectedImage(prev => prev ? {
                ...prev,
                index: newIndex,
                src: prev.images[newIndex]
              } : null);
            }}
          />
        )}
      </AnimatePresence>

      {toast && <Toast message={toast.message} type={toast.type} onClose={() => setToast(null)} />}
    </div>
  );
}
