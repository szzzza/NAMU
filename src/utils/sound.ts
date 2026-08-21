// 알림 효과음 및 음량 조절 유틸리티 (Web Audio API 기반 멜로디 차임 효과음)

let audioCtx: AudioContext | null = null;

function getAudioContext(): AudioContext | null {
  if (typeof window === 'undefined') return null;
  try {
    if (!audioCtx) {
      const AudioContextClass = window.AudioContext || (window as any).webkitAudioContext;
      if (AudioContextClass) {
        audioCtx = new AudioContextClass();
      }
    }
    if (audioCtx && audioCtx.state === 'suspended') {
      audioCtx.resume().catch(() => {});
    }
    return audioCtx;
  } catch {
    return null;
  }
}

/**
 * 맑고 산뜻한 업무 알림 차임 효과음 (Web Audio API)
 * E5 (659Hz) -> G5 (784Hz) -> C6 (1046Hz) 상큼한 3음 멜로디
 * @param volume 0 ~ 100
 */
export function playNotificationSound(volume: number = 80) {
  if (volume <= 0) return;
  const ctx = getAudioContext();
  if (!ctx) return;

  const now = ctx.currentTime;
  const normalizedVol = Math.max(0, Math.min(1, volume / 100));

  const masterGain = ctx.createGain();
  masterGain.gain.setValueAtTime(normalizedVol, now);
  masterGain.connect(ctx.destination);

  // 상큼하고 부드러운 3단계 알림 차임
  const notes = [
    { freq: 659.25, time: 0.0, dur: 0.22, type: 'sine' as OscillatorType },
    { freq: 783.99, time: 0.06, dur: 0.22, type: 'sine' as OscillatorType },
    { freq: 1046.50, time: 0.12, dur: 0.35, type: 'sine' as OscillatorType }
  ];

  notes.forEach(({ freq, time, dur, type }) => {
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    const startTime = now + time;

    osc.type = type;
    osc.frequency.setValueAtTime(freq, startTime);
    // 살짝 올라가는 부드러운 피치 글라이드
    osc.frequency.exponentialRampToValueAtTime(freq * 1.03, startTime + dur * 0.5);

    // 자연스럽고 풍부한 엔벨로프
    gain.gain.setValueAtTime(0.001, startTime);
    gain.gain.linearRampToValueAtTime(0.3, startTime + 0.02);
    gain.gain.exponentialRampToValueAtTime(0.001, startTime + dur);

    osc.connect(gain);
    gain.connect(masterGain);

    osc.start(startTime);
    osc.stop(startTime + dur);
  });
}

/**
 * 맑고 선명한 '띵-동 (Ding-Dong)' 2음 메시지 알림음 (Web Audio API)
 * 1음('띵'): G5 (784Hz) + 배음 -> 2음('동'): E5 (659Hz) + 배음 부드러운 여운
 * @param volume 0 ~ 100
 */
export function playMessageSound(volume: number = 80) {
  if (volume <= 0) return;
  const ctx = getAudioContext();
  if (!ctx) return;

  const now = ctx.currentTime;
  const normalizedVol = Math.max(0, Math.min(1, volume / 100));

  const masterGain = ctx.createGain();
  masterGain.gain.setValueAtTime(normalizedVol, now);
  masterGain.connect(ctx.destination);

  // '띵' (Ding, G5) -> '동' (Dong, E5) 2단계 하향 차임벨
  const dingDongNotes = [
    // 1st note: '띵' (G5: 783.99Hz, 0.0s 시작, 밝고 맑은 타격)
    { freq: 783.99, overtone: 1567.98, startTime: 0.0, duration: 0.55, gainLevel: 0.36 },
    // 2nd note: '동' (E5: 659.25Hz, 0.26s 시작, 부드럽고 깊은 여운)
    { freq: 659.25, overtone: 1318.50, startTime: 0.26, duration: 0.8, gainLevel: 0.38 }
  ];

  dingDongNotes.forEach(({ freq, overtone, startTime, duration, gainLevel }) => {
    const noteStart = now + startTime;

    // 기본음 (Fundamental sine wave)
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = 'sine';
    osc.frequency.setValueAtTime(freq, noteStart);

    gain.gain.setValueAtTime(0.0001, noteStart);
    gain.gain.linearRampToValueAtTime(gainLevel, noteStart + 0.008); // 경쾌한 벨 타격
    gain.gain.exponentialRampToValueAtTime(0.0001, noteStart + duration);

    osc.connect(gain);
    gain.connect(masterGain);

    osc.start(noteStart);
    osc.stop(noteStart + duration);

    // 맑은 벨 공명 배음 (Harmonic overtone)
    const overtoneOsc = ctx.createOscillator();
    const overtoneGain = ctx.createGain();
    overtoneOsc.type = 'sine';
    overtoneOsc.frequency.setValueAtTime(overtone, noteStart);

    overtoneGain.gain.setValueAtTime(0.0001, noteStart);
    overtoneGain.gain.linearRampToValueAtTime(gainLevel * 0.22, noteStart + 0.005);
    overtoneGain.gain.exponentialRampToValueAtTime(0.0001, noteStart + duration * 0.55);

    overtoneOsc.connect(overtoneGain);
    overtoneGain.connect(masterGain);

    overtoneOsc.start(noteStart);
    overtoneOsc.stop(noteStart + duration);
  });
}

// 하위 호환성을 위한 alias 내보내기
export const playNamuNotificationSound = playNotificationSound;
export const playNamuMessageSound = playMessageSound;
