import React, { useEffect, useMemo, useRef } from 'react';
import { CheckCircle2, ChevronDown, ChevronUp, Sparkles, XCircle } from 'lucide-react';
import type { AvailabilityResult } from '../types';
import { triggerHaptic } from '../lib/soundAndHaptics';

interface AlarmTimeWheelProps {
  selectedMinutes: number;
  onChangeMinutes: (minutes: number) => void;
  availability: AvailabilityResult;
  onPickNearest: () => void;
  nearestAvailable: number | null;
}

const MINUTE_OPTIONS = [0, 10, 20, 30, 40, 50];
const ITEM_HEIGHT = 48;

function formatHour12Label(h24: number): string {
  const period = h24 >= 12 ? 'م' : 'ص';
  const h12 = h24 % 12 === 0 ? 12 : h24 % 12;
  return `${h12} ${period}`;
}

export const AlarmTimeWheel: React.FC<AlarmTimeWheelProps> = ({
  selectedMinutes,
  onChangeMinutes,
  availability,
  onPickNearest,
  nearestAvailable,
}) => {
  const hourListRef = useRef<HTMLDivElement | null>(null);
  const minListRef = useRef<HTMLDivElement | null>(null);
  const isProgrammaticScroll = useRef(false);

  const hourOptions = useMemo(() => Array.from({ length: 24 }, (_, i) => i), []);

  const currentHour = Math.floor(selectedMinutes / 60);
  const currentMinute = Math.floor((selectedMinutes % 60) / 10) * 10;

  // Sync scroll position when selectedMinutes changes externally (e.g., "أقرب ساعة فاضية")
  useEffect(() => {
    const hourEl = hourListRef.current;
    const minEl = minListRef.current;
    const targetHourTop = currentHour * ITEM_HEIGHT;
    const minIdx = MINUTE_OPTIONS.indexOf(currentMinute);
    const targetMinTop = Math.max(0, minIdx) * ITEM_HEIGHT;

    const shouldScrollHour =
      hourEl !== null && Math.abs(hourEl.scrollTop - targetHourTop) > ITEM_HEIGHT / 2;
    const shouldScrollMin =
      minEl !== null && Math.abs(minEl.scrollTop - targetMinTop) > ITEM_HEIGHT / 2;

    if (!shouldScrollHour && !shouldScrollMin) return;

    isProgrammaticScroll.current = true;
    if (shouldScrollHour && hourEl) {
      hourEl.scrollTo({
        top: targetHourTop,
        behavior: 'smooth',
      });
    }
    if (shouldScrollMin && minEl) {
      minEl.scrollTo({
        top: targetMinTop,
        behavior: 'smooth',
      });
    }
    const timer = setTimeout(() => {
      isProgrammaticScroll.current = false;
    }, 320);
    return () => clearTimeout(timer);
  }, [currentHour, currentMinute]);

  const handleHourScroll = () => {
    if (isProgrammaticScroll.current || !hourListRef.current) return;
    const idx = Math.round(hourListRef.current.scrollTop / ITEM_HEIGHT);
    const clamped = Math.max(0, Math.min(23, idx));
    if (clamped !== currentHour) {
      triggerHaptic(10);
      onChangeMinutes(clamped * 60 + currentMinute);
    }
  };

  const handleMinScroll = () => {
    if (isProgrammaticScroll.current || !minListRef.current) return;
    const idx = Math.round(minListRef.current.scrollTop / ITEM_HEIGHT);
    const clamped = Math.max(0, Math.min(MINUTE_OPTIONS.length - 1, idx));
    const newMin = MINUTE_OPTIONS[clamped];
    if (newMin !== currentMinute) {
      triggerHaptic(10);
      onChangeMinutes(currentHour * 60 + newMin);
    }
  };

  const stepHour = (delta: number) => {
    const nextH = (currentHour + delta + 24) % 24;
    triggerHaptic(12);
    onChangeMinutes(nextH * 60 + currentMinute);
  };

  const stepMinute = (delta: number) => {
    const idx = MINUTE_OPTIONS.indexOf(currentMinute);
    const nextIdx = (idx + delta + MINUTE_OPTIONS.length) % MINUTE_OPTIONS.length;
    triggerHaptic(12);
    onChangeMinutes(currentHour * 60 + MINUTE_OPTIONS[nextIdx]);
  };

  return (
    <div className="space-y-4">
      <div className="flex items-center justify-between gap-3">
        <span className="text-sm font-semibold text-slate-700">اختر الساعة والدقيقة</span>
        <button
          type="button"
          onClick={() => {
            triggerHaptic(20);
            onPickNearest();
          }}
          disabled={nearestAvailable === null}
          className="inline-flex items-center gap-1.5 min-h-[44px] px-4 py-2 rounded-xl bg-[#0A1633] text-[#F3D37A] font-bold text-sm border border-[#D4AF37]/50 hover:bg-[#122452] active:scale-[0.97] transition-all disabled:opacity-45 disabled:cursor-not-allowed whitespace-nowrap shrink-0"
        >
          <Sparkles className="w-4 h-4 shrink-0" />
          <span>أقرب ساعة فاضية</span>
        </button>
      </div>

      {/* Alarm Picker Wheels (LTR order: Hour : Minute) */}
      <div
        dir="ltr"
        className="relative bg-[#07112B] rounded-2xl border border-[#D4AF37]/35 p-4 overflow-hidden select-none shadow-inner"
      >
        {/* Highlight Selection Band */}
        <div
          className="pointer-events-none absolute left-4 right-4 top-1/2 -translate-y-1/2 h-[48px] rounded-xl bg-[#D4AF37]/15 border-y border-[#D4AF37]/60"
          aria-hidden="true"
        />

        <div className="relative z-10 grid grid-cols-[1fr_auto_1fr] items-center gap-2">
          {/* Hour Wheel */}
          <div className="flex flex-col items-center">
            <button
              type="button"
              onClick={() => stepHour(-1)}
              aria-label="الساعة السابقة"
              className="min-h-[36px] min-w-[44px] flex items-center justify-center text-[#F3D37A]/80 hover:text-[#F3D37A] active:scale-90 transition-transform"
            >
              <ChevronUp className="w-5 h-5" />
            </button>
            <div
              ref={hourListRef}
              onScroll={handleHourScroll}
              className="h-[144px] w-full overflow-y-auto snap-y snap-mandatory no-scrollbar"
              style={{ paddingTop: ITEM_HEIGHT, paddingBottom: ITEM_HEIGHT }}
            >
              {hourOptions.map((h) => {
                const active = h === currentHour;
                return (
                  <button
                    key={h}
                    type="button"
                    onClick={() => {
                      triggerHaptic(12);
                      onChangeMinutes(h * 60 + currentMinute);
                    }}
                    className={`w-full h-[48px] snap-center flex items-center justify-center font-display tabular-nums transition-all ${
                      active
                        ? 'text-xl font-extrabold text-[#FFF4C4] scale-105'
                        : 'text-base font-medium text-slate-400/70 hover:text-slate-200'
                    }`}
                  >
                    {formatHour12Label(h)}
                  </button>
                );
              })}
            </div>
            <button
              type="button"
              onClick={() => stepHour(1)}
              aria-label="الساعة التالية"
              className="min-h-[36px] min-w-[44px] flex items-center justify-center text-[#F3D37A]/80 hover:text-[#F3D37A] active:scale-90 transition-transform"
            >
              <ChevronDown className="w-5 h-5" />
            </button>
          </div>

          <div className="text-2xl font-extrabold text-[#D4AF37] pb-1">:</div>

          {/* Minute Wheel (10-min intervals) */}
          <div className="flex flex-col items-center">
            <button
              type="button"
              onClick={() => stepMinute(-1)}
              aria-label="الدقيقة السابقة"
              className="min-h-[36px] min-w-[44px] flex items-center justify-center text-[#F3D37A]/80 hover:text-[#F3D37A] active:scale-90 transition-transform"
            >
              <ChevronUp className="w-5 h-5" />
            </button>
            <div
              ref={minListRef}
              onScroll={handleMinScroll}
              className="h-[144px] w-full overflow-y-auto snap-y snap-mandatory no-scrollbar"
              style={{ paddingTop: ITEM_HEIGHT, paddingBottom: ITEM_HEIGHT }}
            >
              {MINUTE_OPTIONS.map((m) => {
                const active = m === currentMinute;
                return (
                  <button
                    key={m}
                    type="button"
                    onClick={() => {
                      triggerHaptic(12);
                      onChangeMinutes(currentHour * 60 + m);
                    }}
                    className={`w-full h-[48px] snap-center flex items-center justify-center font-display tabular-nums transition-all ${
                      active
                        ? 'text-xl font-extrabold text-[#FFF4C4] scale-105'
                        : 'text-base font-medium text-slate-400/70 hover:text-slate-200'
                    }`}
                  >
                    {String(m).padStart(2, '0')}
                  </button>
                );
              })}
            </div>
            <button
              type="button"
              onClick={() => stepMinute(1)}
              aria-label="الدقيقة التالية"
              className="min-h-[36px] min-w-[44px] flex items-center justify-center text-[#F3D37A]/80 hover:text-[#F3D37A] active:scale-90 transition-transform"
            >
              <ChevronDown className="w-5 h-5" />
            </button>
          </div>
        </div>
      </div>

      {/* Live Availability Feedback */}
      <div
        role="status"
        aria-live="polite"
        className={`flex items-center gap-3 p-4 rounded-xl border text-base font-bold transition-colors ${
          availability.available
            ? 'bg-emerald-50 border-emerald-300 text-emerald-900'
            : 'bg-rose-50 border-rose-300 text-rose-900'
        }`}
      >
        {availability.available ? (
          <CheckCircle2 className="w-6 h-6 text-emerald-600 shrink-0" />
        ) : (
          <XCircle className="w-6 h-6 text-rose-600 shrink-0" />
        )}
        <span className="tabular-nums leading-snug">{availability.message}</span>
      </div>
    </div>
  );
};
