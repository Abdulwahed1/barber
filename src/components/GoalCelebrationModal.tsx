import React, { useMemo } from 'react';
import { Volume2, VolumeX } from 'lucide-react';
import { RoyalCrownIcon } from './RoyalIcons';

interface GoalCelebrationModalProps {
  open: boolean;
  muted: boolean;
  onToggleMute: () => void;
  onClose: () => void;
  queueNumber: number;
  code4: string;
}

export const GoalCelebrationModal: React.FC<GoalCelebrationModalProps> = ({
  open,
  muted,
  onToggleMute,
  onClose,
  queueNumber,
  code4,
}) => {
  const pieces = useMemo(() => {
    return Array.from({ length: 24 }, (_, idx) => ({
      id: idx,
      left: `${(idx * 4.1 + (idx % 3) * 2) % 96}%`,
      delay: `${(idx % 6) * 0.14}s`,
      dur: `${2.1 + (idx % 5) * 0.25}s`,
      tx: `${((idx % 2 === 0 ? 1 : -1) * (15 + (idx % 4) * 12))}px`,
      rot: `${(idx % 2 === 0 ? 1 : -1) * (320 + idx * 25)}deg`,
      isBall: idx % 4 === 0,
      color: idx % 3 === 0 ? '#F3D37A' : idx % 3 === 1 ? '#FFFFFF' : '#D4AF37',
    }));
  }, []);

  if (!open) return null;

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center p-5 bg-[#040A1A]/85 backdrop-blur-sm"
      role="dialog"
      aria-modal="true"
      aria-label="تأكيد الحجز"
    >
      {/* Non-blocking Golden Confetti & Flying Footballs */}
      <div className="pointer-events-none fixed inset-0 overflow-hidden" aria-hidden="true">
        {pieces.map((p) => (
          <div
            key={p.id}
            className="absolute -top-6 animate-confetti-fall"
            style={
              {
                left: p.left,
                animationDelay: p.delay,
                '--dur': p.dur,
                '--tx': p.tx,
                '--rot': p.rot,
              } as React.CSSProperties
            }
          >
            {p.isBall ? (
              <svg viewBox="0 0 24 24" className="w-6 h-6">
                <circle cx="12" cy="12" r="10" fill="#FFFFFF" stroke="#D4AF37" strokeWidth="2" />
                <polygon points="12,7 16,10 14.5,15 9.5,15 8,10" fill="#0A1633" />
              </svg>
            ) : (
              <span
                className="block w-3 h-4 rounded-sm"
                style={{ backgroundColor: p.color }}
              />
            )}
          </div>
        ))}
      </div>

      {/* Main Celebration Card */}
      <div className="relative z-10 w-full max-w-md bg-gradient-to-b from-[#0F204B] to-[#08122E] border-2 border-[#D4AF37] rounded-3xl p-6 text-center text-white shadow-2xl space-y-5">
        <div className="flex items-center justify-between">
          <button
            type="button"
            onClick={onToggleMute}
            className="min-h-[44px] px-3 rounded-xl bg-white/10 hover:bg-white/15 text-slate-100 text-xs font-semibold inline-flex items-center gap-1.5 transition-colors"
          >
            {muted ? <VolumeX className="w-4 h-4 text-rose-300" /> : <Volume2 className="w-4 h-4 text-[#F3D37A]" />}
            <span>{muted ? 'تشغيل الصوت' : 'كتم الصوت'}</span>
          </button>
          <RoyalCrownIcon className="w-8 h-8" />
        </div>

        <div className="space-y-2 py-2">
          <p className="text-sm font-semibold text-[#F3D37A]">هلا مدريد · تم الحجز</p>
          <h2 className="text-5xl font-extrabold font-display royal-gold-shimmer py-1">
            هـــدف!
          </h2>
          <p className="text-base text-slate-200">
            تم تثبيت دورك بنجاح في الصالون الملكي
          </p>
        </div>

        <div className="grid grid-cols-2 gap-3 bg-[#060E22]/75 border border-[#D4AF37]/30 rounded-2xl p-4">
          <div>
            <div className="text-xs text-slate-300">رقم الدور</div>
            <div className="text-3xl font-extrabold text-[#F3D37A] tabular-nums mt-1">
              #{queueNumber}
            </div>
          </div>
          <div>
            <div className="text-xs text-slate-300">الرمز السري</div>
            <div className="text-3xl font-extrabold text-white tabular-nums mt-1 tracking-widest">
              {code4}
            </div>
          </div>
        </div>

        <button
          type="button"
          onClick={onClose}
          className="w-full min-h-[52px] rounded-2xl bg-[#D4AF37] text-[#060E22] font-extrabold text-lg hover:bg-[#E7C655] active:scale-[0.98] transition-transform"
        >
          عرض بطاقة الحجز
        </button>
      </div>
    </div>
  );
};
