import React from 'react';
import { BellRing } from 'lucide-react';
import { formatMinutes12h } from '../lib/istanbulTime';

interface TurnApproachingOverlayProps {
  open: boolean;
  expectedStartMin: number;
  queueNumber: number;
  onDismiss: () => void;
}

export const TurnApproachingOverlay: React.FC<TurnApproachingOverlayProps> = ({
  open,
  expectedStartMin,
  queueNumber,
  onDismiss,
}) => {
  if (!open) return null;

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center p-5 bg-[#050C20]/90 backdrop-blur-sm"
      role="alertdialog"
      aria-modal="true"
      aria-label="قرّب دورك"
    >
      <div className="w-full max-w-md bg-gradient-to-b from-[#112456] to-[#08122E] border-2 border-[#F3D37A] rounded-3xl p-6 text-center text-white space-y-5 shadow-2xl">
        <div className="w-16 h-16 mx-auto rounded-2xl bg-[#D4AF37]/20 border border-[#D4AF37] flex items-center justify-center">
          <BellRing className="w-9 h-9 text-[#F3D37A]" />
        </div>

        <div className="space-y-2">
          <h2 className="text-3xl font-extrabold font-display text-[#F3D37A]">
            قرّب دورك!
          </h2>
          <p className="text-base text-slate-100 leading-relaxed">
            تبقّى زبون واحد فقط قبلك. يرجى التواجد في المحل قبل موعدك بـ 5 دقائق.
          </p>
        </div>

        <div className="bg-[#060E22]/80 border border-[#D4AF37]/30 rounded-2xl p-4 flex items-center justify-around">
          <div>
            <div className="text-xs text-slate-300">رقمك</div>
            <div className="text-2xl font-extrabold text-white tabular-nums">#{queueNumber}</div>
          </div>
          <div className="h-10 w-px bg-white/15" />
          <div>
            <div className="text-xs text-slate-300">الموعد المتوقع</div>
            <div className="text-xl font-extrabold text-[#F3D37A] tabular-nums">
              {formatMinutes12h(expectedStartMin)}
            </div>
          </div>
        </div>

        <button
          type="button"
          onClick={onDismiss}
          className="w-full min-h-[52px] rounded-2xl bg-[#D4AF37] text-[#060E22] font-extrabold text-lg hover:bg-[#E7C655] active:scale-[0.98] transition-transform"
        >
          فهمت، أنا في طريقي
        </button>
      </div>
    </div>
  );
};
