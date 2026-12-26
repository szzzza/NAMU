import { useEffect, useState } from 'react';
import {
  FullStatusConfig,
  getCachedStatusConfig,
  subscribeFullStatusConfig,
} from '../services/jobSeekerStatusMappingService';

/**
 * 관리자 설정(admin_settings/job_seeker_status_mapping)을 실시간 구독하는 훅.
 * 설정이 저장되면 즉시 새 매핑/상태 목록을 반환하여 모든 뱃지 색상이 즉시 갱신됩니다.
 */
export function useFullStatusConfig(): FullStatusConfig {
  const [config, setConfig] = useState<FullStatusConfig>(() => getCachedStatusConfig());

  useEffect(() => {
    return subscribeFullStatusConfig((nextConfig) => {
      setConfig(nextConfig);
    });
  }, []);

  return config;
}
