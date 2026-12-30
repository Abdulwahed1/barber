import React from 'react';

interface ErrorBoundaryState {
  hasError: boolean;
  message: string;
}

export class ErrorBoundary extends React.Component<
  { children: React.ReactNode },
  ErrorBoundaryState
> {
  constructor(props: { children: React.ReactNode }) {
    super(props);
    this.state = { hasError: false, message: '' };
  }

  static getDerivedStateFromError(error: Error): ErrorBoundaryState {
    return {
      hasError: true,
      message: error?.message || 'حدث خطأ غير متوقع في التطبيق.',
    };
  }

  render() {
    if (this.state.hasError) {
      let friendly = 'حدث خطأ أثناء الاتصال بقاعدة البيانات. يرجى تحديث الصفحة والمحاولة مرة أخرى.';
      try {
        const parsed = JSON.parse(this.state.message);
        if (parsed?.error) {
          friendly = `تعذر إتمام العملية (${parsed.operationType || 'read'}): تأكد من صلاحيات الاتصال.`;
        }
      } catch {
        if (this.state.message) friendly = this.state.message;
      }

      return (
        <div
          dir="rtl"
          className="min-h-screen bg-[#060E22] text-white flex items-center justify-center p-6"
        >
          <div className="max-w-md w-full bg-[#0D1B3E] border border-[#D4AF37]/40 rounded-2xl p-6 text-center space-y-4">
            <h2 className="text-xl font-bold text-[#F3D37A]">تنبيه من الصالون الملكي</h2>
            <p className="text-sm text-slate-200 leading-relaxed">{friendly}</p>
            <button
              type="button"
              onClick={() => window.location.reload()}
              className="w-full min-h-[48px] rounded-xl bg-[#D4AF37] text-[#060E22] font-bold text-base hover:bg-[#E5C453] active:scale-[0.98] transition-transform"
            >
              إعادة تحميل الصفحة
            </button>
          </div>
        </div>
      );
    }

    return this.props.children;
  }
}
