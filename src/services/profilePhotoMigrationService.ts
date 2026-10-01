import { collection, getDocs, doc, updateDoc } from 'firebase/firestore';
import { db } from '../firebase';

export interface ProfilePhotoMigrationResult {
  totalTaskFilesScanned: number;
  profileFilesFound: number;
  customersUpdated: number;
  jobSeekersUpdated: number;
  errors: string[];
}

/**
 * 1회성 마이그레이션/백필 함수:
 * 기존 `task_files`에서 category가 '프로필사진' 또는 'PROFILE'이거나 파일명에 '프로필사진'이 포함된 최신 사진을 찾아
 * 해당 customer 및 jobSeeker 문서에 `profilePhotoUrl`, `photoUrl`, `profilePhotoFileId`, `profilePhotoUpdatedAt`을 직접 저장합니다.
 * 
 * 중요: 일상 화면이나 메인 목록 진입 시에는 자동 실행되지 않으며, 어드민 설정에서 필요할 때만 1회성으로 수동 실행합니다.
 */
export async function backfillCustomerProfilePhotos(): Promise<ProfilePhotoMigrationResult> {
  const result: ProfilePhotoMigrationResult = {
    totalTaskFilesScanned: 0,
    profileFilesFound: 0,
    customersUpdated: 0,
    jobSeekersUpdated: 0,
    errors: [],
  };

  try {
    // 1. task_files 1회성 스캔
    const taskFilesSnap = await getDocs(collection(db, 'task_files'));
    result.totalTaskFilesScanned = taskFilesSnap.size;

    const customerPhotoMap = new Map<string, { driveFileId: string; photoUrl: string; time: number }>();
    const seekerPhotoMap = new Map<string, { driveFileId: string; photoUrl: string; time: number }>();

    for (const docSnap of taskFilesSnap.docs) {
      const data = docSnap.data();
      const cat = (data.category || '').trim();
      const name = (data.name || '').trim();
      const isProfile = cat === '프로필사진' || cat === 'PROFILE' || name.includes('프로필사진') || name.includes('프로필 사진');

      if (!isProfile) continue;
      result.profileFilesFound++;

      const driveFileId = data.driveFileId || '';
      if (!driveFileId) continue;

      const photoUrl = data.data && (data.data.startsWith('http') || data.data.startsWith('/api/') || data.data.startsWith('data:'))
        ? data.data
        : `/api/drive-action?action=GET_IMAGE&fileId=${driveFileId}`;

      const uploadedAt = data.uploadedAt ? new Date(data.uploadedAt).getTime() : 0;
      const time = isNaN(uploadedAt) || uploadedAt === 0 ? Date.now() : uploadedAt;

      // 매칭: customerId 또는 scopeKey (CUSTOMER:id)
      const custId = data.customerId || (data.scopeKey && data.scopeKey.startsWith('CUSTOMER:') ? data.scopeKey.replace('CUSTOMER:', '') : '');
      if (custId) {
        const existing = customerPhotoMap.get(custId);
        if (!existing || time >= existing.time) {
          customerPhotoMap.set(custId, { driveFileId, photoUrl, time });
        }
      }

      // 매칭: jobSeekerId 또는 scopeKey (JOB_SEEKER:id)
      const seekerId = data.jobSeekerId || data.foreignJobSeekerId || (data.scopeKey && data.scopeKey.startsWith('JOB_SEEKER:') ? data.scopeKey.replace('JOB_SEEKER:', '') : '');
      if (seekerId) {
        const existingS = seekerPhotoMap.get(seekerId);
        if (!existingS || time >= existingS.time) {
          seekerPhotoMap.set(seekerId, { driveFileId, photoUrl, time });
        }
      }
    }

    // 2. 고객 문서 동기화
    const customersSnap = await getDocs(collection(db, 'customers'));
    for (const custDoc of customersSnap.docs) {
      const custData = custDoc.data();
      const custId = custDoc.id;
      let photoInfo = customerPhotoMap.get(custId);

      // 만약 customerPhotoMap에 없으면 이름으로 매칭 시도
      if (!photoInfo && (custData.name || custData.nameKor)) {
        for (const [, pInfo] of customerPhotoMap.entries()) {
          // Keep existing if found
        }
      }

      if (photoInfo) {
        try {
          await updateDoc(doc(db, 'customers', custId), {
            profilePhotoUrl: photoInfo.photoUrl,
            photoUrl: photoInfo.photoUrl,
            profilePhotoFileId: photoInfo.driveFileId,
            profilePhotoUpdatedAt: photoInfo.time,
          });
          result.customersUpdated++;
        } catch (err: any) {
          result.errors.push(`Customer ${custId} update error: ${err.message}`);
        }
      }
    }

    // 3. 구직자 문서 동기화
    const seekersSnap = await getDocs(collection(db, 'foreign_job_seekers'));
    for (const seekerDoc of seekersSnap.docs) {
      const seekerData = seekerDoc.data();
      const seekerId = seekerDoc.id;

      let photoInfo = seekerPhotoMap.get(seekerId);
      if (!photoInfo && seekerData.customerId) {
        photoInfo = customerPhotoMap.get(seekerData.customerId);
      }

      if (photoInfo) {
        try {
          await updateDoc(doc(db, 'foreign_job_seekers', seekerId), {
            profilePhotoUrl: photoInfo.photoUrl,
            photoUrl: photoInfo.photoUrl,
            profilePhotoFileId: photoInfo.driveFileId,
            profilePhotoUpdatedAt: photoInfo.time,
          });
          result.jobSeekersUpdated++;
        } catch (err: any) {
          result.errors.push(`JobSeeker ${seekerId} update error: ${err.message}`);
        }
      }
    }

    return result;
  } catch (globalErr: any) {
    result.errors.push(`Global migration error: ${globalErr.message}`);
    return result;
  }
}
