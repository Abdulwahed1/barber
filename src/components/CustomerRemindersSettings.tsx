import React, { useEffect, useRef, useState } from 'react';
import { Bell } from 'lucide-react';
import {
  DEFAULT_REMINDERS_CONFIG,
  normalizeRemindersConfig,
  saveRemindersConfig,
} from '../lib/bookingService';
import type { RemindersConfig } from '../types';
import { RoyalCrownIcon } from './RoyalIcons';

interface CustomerRemindersSettingsProps {
  shopName: string;
  savedReminders: RemindersConfig;
}

const PRESET_DAYS = [7, 15, 30] as const;

function isPresetDay(days: number): boolean {
  return (PRESET_DAYS as readonly number[]).includes(days);
}

function toAsciiDigits(raw: string): string {
  return raw
    .replace(/[٠-٩]/g, (d) => String('٠١٢٣٤٥٦٧٨٩'.indexOf(d)))
    .replace(/\D/g, '');
}

function formatDaysArabic(days: number): string {
  if (days === 1) return 'يوم واحد';
  if (days === 2) return 'يومين';
  if (days >= 3 && days <= 10) return `${days} أيام`;
  return `${days} يوماً`;
}

export const CustomerRemindersSettings: React.FC<CustomerRemindersSettingsProps> = ({
  shopName,
  savedReminders,
}) => {
  const initial = normalizeRemindersConfig(savedReminders);

  const [enabled, setEnabled] = useState<boolean>(initial.enabled);
  const [afterDays, setAfterDays] = useState<number>(initial.afterDays);
  const [isCustomMode, setIsCustomMode] = useState<boolean>(() => !isPresetDay(initial.afterDays));
  const [customDaysText, setCustomDaysText] = useState<string>(String(initial.afterDays));
  const [message, setMessage] = useState<string>(initial.message);
  const [pushNotification, setPushNotification] = useState<boolean>(initial.pushNotification);
  const [walletPass, setWalletPass] = useState<boolean>(initial.walletPass);

  const [showSavedBadge, setShowSavedBadge] = useState<boolean>(false);
  const [validationError, setValidationError] = useState<string | null>(null);
  const [saveError, setSaveError] = useState<string | null>(null);

  const debounceTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const savedBadgeTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const lastSavedKeyRef = useRef<string>(JSON.stringify(initial));
  const hasPendingEditRef = useRef<boolean>(false);
  const saveSeqRef = useRef<number>(0);

  // Sync updates arriving from Firestore snapshot without interrupting active typing
  useEffect(() => {
    const normalized = normalizeRemindersConfig(savedReminders);
    const incomingKey = JSON.stringify(normalized);
    if (incomingKey !== lastSavedKeyRef.current && !hasPendingEditRef.current) {
      lastSavedKeyRef.current = incomingKey;
      setEnabled(normalized.enabled);
      setAfterDays(normalized.afterDays);
      setIsCustomMode(!isPresetDay(normalized.afterDays));
      setCustomDaysText(String(normalized.afterDays));
      setMessage(normalized.message);
      setPushNotification(normalized.pushNotification);
      setWalletPass(normalized.walletPass);
    }
  }, [savedReminders]);

  useEffect(() => {
    return () => {
      if (debounceTimerRef.current) clearTimeout(debounceTimerRef.current);
      if (savedBadgeTimerRef.current) clearTimeout(savedBadgeTimerRef.current);
    };
  }, []);

  const flashSavedBadge = () => {
    setShowSavedBadge(true);
    if (savedBadgeTimerRef.current) clearTimeout(savedBadgeTimerRef.current);
    savedBadgeTimerRef.current = setTimeout(() => {
      setShowSavedBadge(false);
    }, 2000);
  };

  const clearDebounce = () => {
    if (debounceTimerRef.current) {
      clearTimeout(debounceTimerRef.current);
      debounceTimerRef.current = null;
    }
  };

  const persistReminders = async (
    next: RemindersConfig,
    onRevert?: () => void
  ): Promise<void> => {
    clearDebounce();
    const clean = normalizeRemindersConfig(next);
    const nextKey = JSON.stringify(clean);
    if (nextKey === lastSavedKeyRef.current) {
      hasPendingEditRef.current = false;
      return;
    }

    const seq = ++saveSeqRef.current;
    hasPendingEditRef.current = true;
    setSaveError(null);

    try {
      await saveRemindersConfig(clean);
      if (seq === saveSeqRef.current) {
        lastSavedKeyRef.current = nextKey;
        hasPendingEditRef.current = false;
        flashSavedBadge();
      }
    } catch {
      if (seq === saveSeqRef.current) {
        hasPendingEditRef.current = false;
        setSaveError('تعذر حفظ الإعدادات. تحقق من الاتصال وحاول مجدداً.');
        if (onRevert) onRevert();
      }
    }
  };

  const scheduleDebouncedSave = (next: RemindersConfig) => {
    clearDebounce();
    hasPendingEditRef.current = true;
    debounceTimerRef.current = setTimeout(() => {
      void persistReminders(next);
    }, 1000);
  };

  const handleToggleEnabled = () => {
    const prevEnabled = enabled;
    const nextEnabled = !prevEnabled;
    const safeMessage = message.trim() || initial.message || DEFAULT_REMINDERS_CONFIG.message;
    const safeDays = afterDays >= 1 && afterDays <= 365 ? afterDays : initial.afterDays;

    setEnabled(nextEnabled);
    setValidationError(null);
    if (!message.trim()) setMessage(safeMessage);

    void persistReminders(
      {
        enabled: nextEnabled,
        afterDays: safeDays,
        message: safeMessage,
        pushNotification,
        walletPass,
      },
      () => setEnabled(prevEnabled)
    );
  };

  const handleSelectPresetDays = (days: number) => {
    if (!enabled) return;
    setIsCustomMode(false);
    setAfterDays(days);
    setCustomDaysText(String(days));

    const trimmed = message.trim();
    if (!trimmed) {
      setValidationError('اكتب نص رسالة التذكير أولاً ليتم الحفظ.');
      return;
    }
    setValidationError(null);
    void persistReminders({
      enabled,
      afterDays: days,
      message: trimmed,
      pushNotification,
      walletPass,
    });
  };

  const handleActivateCustomDays = () => {
    if (!enabled) return;
    setIsCustomMode(true);
    setCustomDaysText(String(afterDays));
  };

  const handleCustomDaysChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    if (!enabled) return;
    const digits = toAsciiDigits(e.target.value).slice(0, 3);
    setCustomDaysText(digits);

    const parsed = Number(digits);
    if (!digits || parsed < 1 || parsed > 365) {
      clearDebounce();
      setValidationError('أدخل عدد أيام بين 1 و 365.');
      return;
    }

    setAfterDays(parsed);
    const trimmed = message.trim();
    if (!trimmed) {
      setValidationError('اكتب نص رسالة التذكير أولاً ليتم الحفظ.');
      return;
    }

    setValidationError(null);
    scheduleDebouncedSave({
      enabled,
      afterDays: parsed,
      message: trimmed,
      pushNotification,
      walletPass,
    });
  };

  const handleCustomDaysBlur = () => {
    if (!enabled) return;
    const parsed = Number(customDaysText);
    const trimmed = message.trim();
    if (customDaysText && parsed >= 1 && parsed <= 365 && trimmed) {
      void persistReminders({
        enabled,
        afterDays: parsed,
        message: trimmed,
        pushNotification,
        walletPass,
      });
    }
  };

  const handleMessageChange = (e: React.ChangeEvent<HTMLTextAreaElement>) => {
    if (!enabled) return;
    const nextMsg = e.target.value.slice(0, 200);
    setMessage(nextMsg);

    const trimmed = nextMsg.trim();
    if (!trimmed) {
      clearDebounce();
      setValidationError('اكتب نص رسالة التذكير أولاً ليتم الحفظ.');
      return;
    }

    if (isCustomMode) {
      const parsed = Number(customDaysText);
      if (!customDaysText || parsed < 1 || parsed > 365) {
        clearDebounce();
        setValidationError('أدخل عدد أيام بين 1 و 365.');
        return;
      }
    }

    setValidationError(null);
    scheduleDebouncedSave({
      enabled,
      afterDays,
      message: trimmed,
      pushNotification,
      walletPass,
    });
  };

  const handleMessageBlur = () => {
    if (!enabled) return;
    const trimmed = message.trim();
    if (trimmed && afterDays >= 1 && afterDays <= 365) {
      void persistReminders({
        enabled,
        afterDays,
        message: trimmed,
        pushNotification,
        walletPass,
      });
    }
  };

  const previewText = message.trim() || DEFAULT_REMINDERS_CONFIG.message;

  return (
    <section
      aria-labelledby="reminders-section-title"
      className="bg-white rounded-3xl p-5 sm:p-7 border border-slate-200 shadow-xl space-y-6"
    >
      {/* Header + Master Toggle + Inline Saved Indicator */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 pb-5 border-b border-slate-200">
        <div className="space-y-1">
          <div className="flex flex-wrap items-center gap-2.5">
            <div className="w-10 h-10 rounded-2xl bg-[#0A1633] text-[#F3D37A] flex items-center justify-center shrink-0">
              <Bell className="w-5 h-5" />
            </div>
            <h2
              id="reminders-section-title"
              className="text-2xl font-extrabold font-display text-[#0A1633]"
            >
              تذكير الزبائن
            </h2>
            <span
              role="status"
              aria-live="polite"
              className={`inline-flex items-center gap-1 px-2.5 py-1 rounded-xl bg-emerald-100 text-emerald-800 text-xs font-extrabold transition-[transform,opacity] duration-200 motion-reduce:transition-none ${
                showSavedBadge
                  ? 'opacity-100 translate-y-0'
                  : 'opacity-0 -translate-y-1 pointer-events-none'
              }`}
            >
              تم الحفظ ✓
            </span>
          </div>
          <p className="text-sm text-slate-600 leading-relaxed">
            أرسل تذكيراً لطيفاً للزبون بعد مرور عدد أيام تختاره من آخر حلاقة ليدعوه للحجز مجدداً.
          </p>
        </div>

        <button
          type="button"
          role="switch"
          aria-checked={enabled}
          aria-label="تشغيل أو إيقاف تذكير الزبائن"
          onClick={handleToggleEnabled}
          className={`self-start sm:self-center inline-flex items-center gap-3 min-h-[48px] px-4 py-2 rounded-2xl border-2 shrink-0 active:scale-[0.97] transition-transform duration-100 motion-reduce:transition-none ${
            enabled
              ? 'bg-emerald-50 border-emerald-500 text-emerald-950'
              : 'bg-slate-100 border-slate-300 text-slate-700'
          }`}
        >
          <span
            dir="rtl"
            className={`inline-flex items-center w-12 h-7 p-0.5 rounded-full shrink-0 ${
              enabled ? 'bg-emerald-600' : 'bg-slate-400'
            }`}
          >
            <span
              className={`inline-block w-6 h-6 rounded-full bg-white shadow transform transition-transform duration-200 motion-reduce:transition-none ${
                enabled ? '-translate-x-5' : 'translate-x-0'
              }`}
            />
          </span>
          <span className="text-sm font-extrabold whitespace-nowrap">
            {enabled ? 'مفعّل' : 'مطفأ'}
          </span>
        </button>
      </div>

      {!enabled && (
        <p className="text-xs font-bold text-slate-500 bg-slate-100 rounded-xl px-4 py-2.5">
          الميزة مطفأة حالياً. فعّل المفتاح أعلاه لتعديل عدد الأيام ونص رسالة التذكير.
        </p>
      )}

      {saveError && (
        <div
          role="alert"
          className="rounded-2xl bg-rose-50 border border-rose-300 text-rose-800 px-4 py-3 text-sm font-bold"
        >
          {saveError}
        </div>
      )}

      {/* Configurable Options (Greyed out & disabled while toggle is OFF) */}
      <div
        aria-disabled={!enabled}
        className={`space-y-6 transition-opacity duration-200 motion-reduce:transition-none ${
          enabled ? 'opacity-100' : 'opacity-45 grayscale pointer-events-none select-none'
        }`}
      >
        {/* Days Picker */}
        <div className="space-y-3">
          <span className="block text-sm font-extrabold text-[#0A1633]">
            إرسال التذكير بعد
          </span>
          <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5">
            {PRESET_DAYS.map((days) => {
              const selected = !isCustomMode && afterDays === days;
              return (
                <button
                  key={days}
                  type="button"
                  disabled={!enabled}
                  onClick={() => handleSelectPresetDays(days)}
                  className={`min-h-[50px] px-4 rounded-2xl border-2 text-sm font-extrabold active:scale-[0.97] transition-transform duration-100 motion-reduce:transition-none ${
                    selected
                      ? 'bg-[#0A1633] border-[#D4AF37] text-[#F3D37A]'
                      : 'bg-slate-50 border-slate-200 text-slate-800 hover:bg-slate-100'
                  }`}
                >
                  {formatDaysArabic(days)}
                </button>
              );
            })}
            <button
              type="button"
              disabled={!enabled}
              onClick={handleActivateCustomDays}
              className={`min-h-[50px] px-4 rounded-2xl border-2 text-sm font-extrabold active:scale-[0.97] transition-transform duration-100 motion-reduce:transition-none ${
                isCustomMode
                  ? 'bg-[#0A1633] border-[#D4AF37] text-[#F3D37A]'
                  : 'bg-slate-50 border-slate-200 text-slate-800 hover:bg-slate-100'
              }`}
            >
              رقم مخصص
            </button>
          </div>

          {isCustomMode && (
            <label className="block pt-1 space-y-1.5 max-w-xs">
              <span className="text-xs font-bold text-slate-600">
                عدد الأيام (من 1 إلى 365)
              </span>
              <div className="flex items-center gap-2">
                <input
                  type="text"
                  inputMode="numeric"
                  dir="ltr"
                  disabled={!enabled}
                  value={customDaysText}
                  onChange={handleCustomDaysChange}
                  onBlur={handleCustomDaysBlur}
                  placeholder="20"
                  className="w-28 min-h-[48px] px-4 rounded-xl border-2 border-slate-300 focus:border-[#0A1633] focus:outline-none bg-slate-50 text-center text-lg font-extrabold tabular-nums"
                />
                <span className="text-sm font-bold text-slate-700">يوم بعد آخر حلاقة</span>
              </div>
            </label>
          )}
        </div>

        {/* Message Input */}
        <div className="space-y-2">
          <div className="flex items-center justify-between gap-2">
            <label htmlFor="reminder-message-input" className="text-sm font-extrabold text-[#0A1633]">
              نص رسالة التذكير
            </label>
            <span className="text-xs font-bold text-slate-500 tabular-nums">
              {message.length}/200
            </span>
          </div>
          <textarea
            id="reminder-message-input"
            rows={3}
            maxLength={200}
            disabled={!enabled}
            value={message}
            onChange={handleMessageChange}
            onBlur={handleMessageBlur}
            placeholder={DEFAULT_REMINDERS_CONFIG.message}
            className="w-full p-4 rounded-2xl border-2 border-slate-200 focus:border-[#0A1633] focus:outline-none bg-slate-50 text-base font-semibold text-slate-900 leading-relaxed resize-none"
          />
          {validationError && enabled && (
            <p className="text-xs font-bold text-rose-700">{validationError}</p>
          )}
        </div>

        {/* Live Notification Preview */}
        <div className="space-y-2.5">
          <span className="block text-sm font-extrabold text-[#0A1633]">
            معاينة حيّة لشكل الإشعار
          </span>
          <div className="rounded-3xl bg-[#0A1633] p-4 sm:p-5 border border-[#D4AF37]/35">
            <div className="max-w-md mx-auto bg-white/95 rounded-2xl p-4 shadow-lg flex items-start gap-3">
              <div className="w-11 h-11 rounded-xl bg-[#0A1633] flex items-center justify-center shrink-0">
                <RoyalCrownIcon className="w-6 h-6" />
              </div>
              <div className="min-w-0 flex-1 space-y-1">
                <div className="flex items-center justify-between gap-2">
                  <span className="text-sm font-extrabold text-[#0A1633] truncate">
                    {shopName}
                  </span>
                  <span className="text-[11px] font-semibold text-slate-500 shrink-0">
                    الآن
                  </span>
                </div>
                <p className="text-sm font-medium text-slate-800 leading-relaxed break-words">
                  {previewText}
                </p>
              </div>
            </div>
            <p className="text-center text-xs text-slate-300 mt-3">
              يظهر للزبون بعد <strong className="text-[#F3D37A]">{formatDaysArabic(afterDays)}</strong> من آخر حلاقة
            </p>
          </div>
        </div>
      </div>
    </section>
  );
};
