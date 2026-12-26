import React, { useState, useEffect, useRef } from 'react';
import { 
  Bell, 
  Volume2, 
  Volume1, 
  VolumeX, 
  Sparkles, 
  Sliders, 
  CheckCircle2, 
  Info,
  Play
} from 'lucide-react';
import { motion, AnimatePresence } from 'motion/react';
import { doc, updateDoc } from 'firebase/firestore';
import { db, handleFirestoreError, OperationType } from '../firebase';
import { UserProfile } from '../types';
import { cn } from '../lib/utils';
import { playNamuNotificationSound, playNamuMessageSound } from '../utils/sound';
import { can } from '../utils/menuPermissionUtils';

interface NotificationSettingsProps {
  profile: UserProfile;
}

export default function NotificationSettings({ profile }: NotificationSettingsProps) {
  const canEdit = can(profile, 'notification-settings', 'edit');
  const [taskSoundEnabled, setTaskSoundEnabled] = useState<boolean>(profile.taskNotificationSound !== false);
  const [messageSoundEnabled, setMessageSoundEnabled] = useState<boolean>(profile.messageNotificationSound !== false);
  const [taskVolume, setTaskVolume] = useState<number>(profile.taskNotificationVolume ?? 80);
  const [messageVolume, setMessageVolume] = useState<number>(profile.messageNotificationVolume ?? 80);
  
  const [playingType, setPlayingType] = useState<'task' | 'message' | null>(null);
  const [saveStatus, setSaveStatus] = useState<string | null>(null);
  const saveTimeoutRef = useRef<NodeJS.Timeout | null>(null);
  const debounceSoundRef = useRef<NodeJS.Timeout | null>(null);

  // Sync state if profile changes externally
  useEffect(() => {
    setTaskSoundEnabled(profile.taskNotificationSound !== false);
    setMessageSoundEnabled(profile.messageNotificationSound !== false);
    if (profile.taskNotificationVolume !== undefined) {
      setTaskVolume(profile.taskNotificationVolume);
    }
    if (profile.messageNotificationVolume !== undefined) {
      setMessageVolume(profile.messageNotificationVolume);
    }
  }, [profile]);

  const showSavedIndicator = (msg: string = '설정이 저장되었습니다.') => {
    setSaveStatus(msg);
    if (saveTimeoutRef.current) clearTimeout(saveTimeoutRef.current);
    saveTimeoutRef.current = setTimeout(() => {
      setSaveStatus(null);
    }, 2000);
  };

  const handleToggleTaskSound = async () => {
    if (!canEdit) return;
    const nextVal = !taskSoundEnabled;
    setTaskSoundEnabled(nextVal);
    try {
      await updateDoc(doc(db, 'users', profile.uid), {
        taskNotificationSound: nextVal
      });
      showSavedIndicator(nextVal ? '업무 알림 소리가 켜졌습니다.' : '업무 알림 소리가 꺼졌습니다.');
      if (nextVal) {
        handlePlayTaskSound(taskVolume);
      }
    } catch (error) {
      handleFirestoreError(error, OperationType.UPDATE, 'users');
    }
  };

  const handleToggleMessageSound = async () => {
    if (!canEdit) return;
    const nextVal = !messageSoundEnabled;
    setMessageSoundEnabled(nextVal);
    try {
      await updateDoc(doc(db, 'users', profile.uid), {
        messageNotificationSound: nextVal
      });
      showSavedIndicator(nextVal ? '메시지 알림 소리가 켜졌습니다.' : '메시지 알림 소리가 꺼졌습니다.');
      if (nextVal) {
        handlePlayMessageSound(messageVolume);
      }
    } catch (error) {
      handleFirestoreError(error, OperationType.UPDATE, 'users');
    }
  };

  const handlePlayTaskSound = (vol: number = taskVolume) => {
    setPlayingType('task');
    playNamuNotificationSound(vol);
    setTimeout(() => setPlayingType(null), 1200);
  };

  const handlePlayMessageSound = (vol: number = messageVolume) => {
    setPlayingType('message');
    playNamuMessageSound(vol);
    setTimeout(() => setPlayingType(null), 1200);
  };

  // 슬라이더 조절 시 실시간 사운드 재생 및 저장 (디바운스 처리)
  const handleTaskVolumeChange = (newVol: number) => {
    if (!canEdit) return;
    setTaskVolume(newVol);
    if (!taskSoundEnabled) {
      setTaskSoundEnabled(true);
    }

    // 디바운스로 즉각 사운드 재생 (슬라이딩 시 부드럽게 재생)
    if (debounceSoundRef.current) clearTimeout(debounceSoundRef.current);
    debounceSoundRef.current = setTimeout(() => {
      handlePlayTaskSound(newVol);
    }, 120);

    // Firestore 저장
    if (saveTimeoutRef.current) clearTimeout(saveTimeoutRef.current);
    saveTimeoutRef.current = setTimeout(async () => {
      try {
        await updateDoc(doc(db, 'users', profile.uid), {
          taskNotificationVolume: newVol,
          taskNotificationSound: true
        });
        showSavedIndicator(`업무 알림 음량이 ${newVol}%로 변경되었습니다.`);
      } catch (error) {
        handleFirestoreError(error, OperationType.UPDATE, 'users');
      }
    }, 500);
  };

  const handleMessageVolumeChange = (newVol: number) => {
    if (!canEdit) return;
    setMessageVolume(newVol);
    if (!messageSoundEnabled) {
      setMessageSoundEnabled(true);
    }

    // 디바운스로 즉각 사운드 재생
    if (debounceSoundRef.current) clearTimeout(debounceSoundRef.current);
    debounceSoundRef.current = setTimeout(() => {
      handlePlayMessageSound(newVol);
    }, 120);

    // Firestore 저장
    if (saveTimeoutRef.current) clearTimeout(saveTimeoutRef.current);
    saveTimeoutRef.current = setTimeout(async () => {
      try {
        await updateDoc(doc(db, 'users', profile.uid), {
          messageNotificationVolume: newVol,
          messageNotificationSound: true
        });
        showSavedIndicator(`메시지 알림 음량이 ${newVol}%로 변경되었습니다.`);
      } catch (error) {
        handleFirestoreError(error, OperationType.UPDATE, 'users');
      }
    }, 500);
  };

  const getVolumeIcon = (volume: number, enabled: boolean) => {
    if (!enabled || volume === 0) return <VolumeX size={18} className="text-neutral-400" />;
    if (volume < 50) return <Volume1 size={18} className="text-blue-500" />;
    return <Volume2 size={18} className="text-blue-600 dark:text-blue-400" />;
  };

  return (
    <div className="max-w-3xl mx-auto space-y-6 pb-12">
      {/* Header */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 pb-4 border-b border-neutral-200 dark:border-neutral-800">
        <div className="flex items-center gap-3.5">
          <div className="p-3 bg-gradient-to-tr from-blue-600 to-indigo-500 text-white rounded-2xl shadow-md shadow-blue-500/20">
            <Bell size={24} />
          </div>
          <div>
            <div className="flex items-center gap-2">
              <h2 className="text-2xl font-bold dark:text-white">알림설정</h2>
              <span className="px-2.5 py-0.5 text-xs font-semibold rounded-full bg-blue-100 dark:bg-blue-950/60 text-blue-700 dark:text-blue-300 border border-blue-200 dark:border-blue-800 flex items-center gap-1">
                <Sparkles size={11} />
                알림 효과음
              </span>
            </div>
            <p className="text-sm text-neutral-500 dark:text-neutral-400 mt-0.5">
              업무 알림 및 메신저 알림 효과음의 켜기/끄기, 스피커 미리듣기, 실시간 음량을 조절합니다.
            </p>
          </div>
        </div>

        {/* 저장 상태 표시 */}
        <AnimatePresence>
          {saveStatus && (
            <motion.div
              initial={{ opacity: 0, y: -8 }}
              animate={{ opacity: 1, y: 0 }}
              exit={{ opacity: 0, y: -8 }}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-emerald-50 dark:bg-emerald-950/50 text-emerald-600 dark:text-emerald-400 text-xs font-medium border border-emerald-200 dark:border-emerald-800/60"
            >
              <CheckCircle2 size={14} />
              {saveStatus}
            </motion.div>
          )}
        </AnimatePresence>
      </div>

      {/* 설정 카드 목록 */}
      <div className="space-y-5">
        {/* Card 1: 업무 알림 소리 */}
        <div className="bg-white dark:bg-neutral-900 p-6 rounded-2xl border border-neutral-200 dark:border-neutral-800 shadow-sm space-y-5 transition-all">
          <div className="flex items-start sm:items-center justify-between gap-4">
            <div className="space-y-1">
              <div className="flex items-center gap-2.5 flex-wrap">
                <p className="text-base font-bold dark:text-white flex items-center gap-2">
                  업무 알림 소리
                  <span className="text-xs px-2 py-0.5 font-normal rounded-md bg-blue-50 dark:bg-blue-950 text-blue-600 dark:text-blue-400 border border-blue-100 dark:border-blue-900">
                    맑은 멜로디 차임
                  </span>
                </p>

                {/* 스피커 아이콘 소리듣기 버튼 */}
                <button
                  type="button"
                  onClick={() => handlePlayTaskSound()}
                  className={cn(
                    "inline-flex items-center gap-1.5 px-3 py-1 rounded-xl text-xs font-semibold transition-all shadow-sm active:scale-95",
                    playingType === 'task'
                      ? "bg-blue-600 text-white ring-2 ring-blue-400 ring-offset-1 dark:ring-offset-neutral-900 animate-pulse"
                      : "bg-blue-50 dark:bg-blue-950/60 text-blue-600 dark:text-blue-400 hover:bg-blue-100 dark:hover:bg-blue-900 border border-blue-200 dark:border-blue-800"
                  )}
                  title="스피커 아이콘을 눌러 업무 알림 효과음을 들어보세요"
                >
                  <Volume2 size={14} className={cn(playingType === 'task' && "animate-bounce")} />
                  소리 듣기
                </button>
              </div>
              <p className="text-xs sm:text-sm text-neutral-500 dark:text-neutral-400">
                새로운 업무 배정이나 상태 변경 등 주요 알림이 도착했을 때 맑고 산뜻한 차임 효과음을 재생합니다.
              </p>
            </div>

            {/* 토글 스위치 */}
            <button 
              type="button"
              disabled={!canEdit}
              onClick={handleToggleTaskSound}
              className={cn(
                "relative inline-flex h-6 w-11 shrink-0 items-center rounded-full transition-colors focus:outline-none disabled:opacity-40 disabled:cursor-not-allowed",
                taskSoundEnabled ? "bg-blue-600" : "bg-neutral-200 dark:bg-neutral-700"
              )}
              title={taskSoundEnabled ? "업무 알림 소리 끄기" : "업무 알림 소리 켜기"}
            >
              <span className={cn(
                "inline-block h-4 w-4 transform rounded-full bg-white transition-transform shadow-sm",
                taskSoundEnabled ? "translate-x-6" : "translate-x-1"
              )} />
            </button>
          </div>

          {/* 음량 조절 슬라이더 영역 */}
          <div className={cn(
            "pt-4 border-t border-neutral-100 dark:border-neutral-800/80 rounded-xl space-y-3 transition-opacity",
            (!taskSoundEnabled || !canEdit) && "opacity-50 pointer-events-none"
          )}>
            <div className="flex items-center justify-between text-xs font-medium text-neutral-600 dark:text-neutral-400">
              <span className="flex items-center gap-1.5">
                <Sliders size={14} className="text-blue-500" />
                업무 알림 음량 조절 (슬라이드 바)
              </span>
              <span className="px-2 py-0.5 rounded-md bg-neutral-100 dark:bg-neutral-800 text-neutral-800 dark:text-neutral-200 font-mono font-bold">
                {taskVolume}%
              </span>
            </div>

            <div className="flex items-center gap-3">
              <button
                type="button"
                onClick={() => handleTaskVolumeChange(taskVolume === 0 ? 80 : 0)}
                className="p-2 rounded-xl hover:bg-neutral-100 dark:hover:bg-neutral-800 transition-colors text-neutral-600 dark:text-neutral-400"
                title={taskVolume === 0 ? "음소거 해제" : "음소거"}
              >
                {getVolumeIcon(taskVolume, taskSoundEnabled)}
              </button>

              {/* Slider Track */}
              <div className="relative flex-1 flex items-center">
                <input
                  type="range"
                  min="0"
                  max="100"
                  step="1"
                  value={taskVolume}
                  onChange={(e) => handleTaskVolumeChange(Number(e.target.value))}
                  className="w-full h-2 bg-neutral-200 dark:bg-neutral-700 rounded-lg appearance-none cursor-pointer accent-blue-600 dark:accent-blue-500 focus:outline-none"
                />
              </div>

              {/* 빠른 프리셋 버튼 */}
              <div className="hidden sm:flex items-center gap-1">
                {[20, 50, 80, 100].map((preset, pIdx) => (
                  <button
                    key={`task-preset-${preset}-${pIdx}`}
                    type="button"
                    onClick={() => handleTaskVolumeChange(preset)}
                    className={cn(
                      "px-2 py-0.5 text-[11px] rounded-md font-medium transition-colors",
                      taskVolume === preset
                        ? "bg-blue-600 text-white"
                        : "bg-neutral-100 dark:bg-neutral-800 hover:bg-neutral-200 dark:hover:bg-neutral-700 text-neutral-600 dark:text-neutral-400"
                    )}
                  >
                    {preset}%
                  </button>
                ))}
              </div>
            </div>
            <p className="text-[11px] text-neutral-400 dark:text-neutral-500">
              * 슬라이드 바를 움직이면 변경된 음량으로 효과음이 실시간 미리 재생됩니다.
            </p>
          </div>
        </div>

        {/* Card 2: 메시지 알림 소리 */}
        <div className="bg-white dark:bg-neutral-900 p-6 rounded-2xl border border-neutral-200 dark:border-neutral-800 shadow-sm space-y-5 transition-all">
          <div className="flex items-start sm:items-center justify-between gap-4">
            <div className="space-y-1">
              <div className="flex items-center gap-2.5 flex-wrap">
                <p className="text-base font-bold dark:text-white flex items-center gap-2">
                  메시지 알림 소리
                  <span className="text-xs px-2 py-0.5 font-normal rounded-md bg-indigo-50 dark:bg-indigo-950 text-indigo-600 dark:text-indigo-400 border border-indigo-100 dark:border-indigo-900">
                    띵-동 (Ding-Dong)
                  </span>
                </p>

                {/* 스피커 아이콘 소리듣기 버튼 */}
                <button
                  type="button"
                  onClick={() => handlePlayMessageSound()}
                  className={cn(
                    "inline-flex items-center gap-1.5 px-3 py-1 rounded-xl text-xs font-semibold transition-all shadow-sm active:scale-95",
                    playingType === 'message'
                      ? "bg-indigo-600 text-white ring-2 ring-indigo-400 ring-offset-1 dark:ring-offset-neutral-900 animate-pulse"
                      : "bg-indigo-50 dark:bg-indigo-950/60 text-indigo-600 dark:text-indigo-400 hover:bg-indigo-100 dark:hover:bg-indigo-900 border border-indigo-200 dark:border-indigo-800"
                  )}
                  title="스피커 아이콘을 눌러 메시지 알림 효과음을 들어보세요"
                >
                  <Volume2 size={14} className={cn(playingType === 'message' && "animate-bounce")} />
                  소리 듣기
                </button>
              </div>
              <p className="text-xs sm:text-sm text-neutral-500 dark:text-neutral-400">
                사내 메신저에 새로운 1:1 메시지나 대화가 도착했을 때 친숙하고 맑은 '띵-동' 알림음을 재생합니다.
              </p>
            </div>

            {/* 토글 스위치 */}
            <button 
              type="button"
              disabled={!canEdit}
              onClick={handleToggleMessageSound}
              className={cn(
                "relative inline-flex h-6 w-11 shrink-0 items-center rounded-full transition-colors focus:outline-none disabled:opacity-40 disabled:cursor-not-allowed",
                messageSoundEnabled ? "bg-indigo-600" : "bg-neutral-200 dark:bg-neutral-700"
              )}
              title={messageSoundEnabled ? "메시지 알림 소리 끄기" : "메시지 알림 소리 켜기"}
            >
              <span className={cn(
                "inline-block h-4 w-4 transform rounded-full bg-white transition-transform shadow-sm",
                messageSoundEnabled ? "translate-x-6" : "translate-x-1"
              )} />
            </button>
          </div>

          {/* 음량 조절 슬라이더 영역 */}
          <div className={cn(
            "pt-4 border-t border-neutral-100 dark:border-neutral-800/80 rounded-xl space-y-3 transition-opacity",
            (!messageSoundEnabled || !canEdit) && "opacity-50 pointer-events-none"
          )}>
            <div className="flex items-center justify-between text-xs font-medium text-neutral-600 dark:text-neutral-400">
              <span className="flex items-center gap-1.5">
                <Sliders size={14} className="text-indigo-500" />
                메시지 알림 음량 조절 (슬라이드 바)
              </span>
              <span className="px-2 py-0.5 rounded-md bg-neutral-100 dark:bg-neutral-800 text-neutral-800 dark:text-neutral-200 font-mono font-bold">
                {messageVolume}%
              </span>
            </div>

            <div className="flex items-center gap-3">
              <button
                type="button"
                onClick={() => handleMessageVolumeChange(messageVolume === 0 ? 80 : 0)}
                className="p-2 rounded-xl hover:bg-neutral-100 dark:hover:bg-neutral-800 transition-colors text-neutral-600 dark:text-neutral-400"
                title={messageVolume === 0 ? "음소거 해제" : "음소거"}
              >
                {getVolumeIcon(messageVolume, messageSoundEnabled)}
              </button>

              {/* Slider Track */}
              <div className="relative flex-1 flex items-center">
                <input
                  type="range"
                  min="0"
                  max="100"
                  step="1"
                  value={messageVolume}
                  onChange={(e) => handleMessageVolumeChange(Number(e.target.value))}
                  className="w-full h-2 bg-neutral-200 dark:bg-neutral-700 rounded-lg appearance-none cursor-pointer accent-indigo-600 dark:accent-indigo-500 focus:outline-none"
                />
              </div>

              {/* 빠른 프리셋 버튼 */}
              <div className="hidden sm:flex items-center gap-1">
                {[20, 50, 80, 100].map((preset, pIdx) => (
                  <button
                    key={`msg-preset-${preset}-${pIdx}`}
                    type="button"
                    onClick={() => handleMessageVolumeChange(preset)}
                    className={cn(
                      "px-2 py-0.5 text-[11px] rounded-md font-medium transition-colors",
                      messageVolume === preset
                        ? "bg-indigo-600 text-white"
                        : "bg-neutral-100 dark:bg-neutral-800 hover:bg-neutral-200 dark:hover:bg-neutral-700 text-neutral-600 dark:text-neutral-400"
                    )}
                  >
                    {preset}%
                  </button>
                ))}
              </div>
            </div>
            <p className="text-[11px] text-neutral-400 dark:text-neutral-500">
              * 슬라이드 바를 움직이면 변경된 음량으로 효과음이 실시간 미리 재생됩니다.
            </p>
          </div>
        </div>

        {/* 도움말 안내 박스 */}
        <div className="p-4 rounded-2xl bg-neutral-50 dark:bg-neutral-900/60 border border-neutral-200 dark:border-neutral-800 flex items-start gap-3">
          <Info size={18} className="text-blue-500 shrink-0 mt-0.5" />
          <div className="text-xs text-neutral-600 dark:text-neutral-400 space-y-1">
            <p className="font-semibold text-neutral-800 dark:text-neutral-200">소리가 들리지 않을 때 확인해 주세요</p>
            <p>1. 브라우저의 소리 재생 권한이 켜져 있는지 확인해 주세요.</p>
            <p>2. 컴퓨터 또는 모바일 기기의 미디어 음량이 음소거(Mute) 상태가 아닌지 확인해 주세요.</p>
            <p>3. 상단의 <span className="font-semibold text-blue-600 dark:text-blue-400">[소리 듣기]</span> 스피커 버튼을 클릭하여 테스트할 수 있습니다.</p>
          </div>
        </div>
      </div>
    </div>
  );
}
