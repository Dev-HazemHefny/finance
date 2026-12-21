import { RequestError } from '../../app/ipc';

export type PageProps = {
  locale: 'ar' | 'en';
};

const arabicDecimal = new Intl.NumberFormat('ar-EG', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
const arabicDate = new Intl.DateTimeFormat('ar-EG', { calendar: 'gregory', timeZone: 'UTC', dateStyle: 'short' });

export function formatJournalAmount(amount: number | bigint, locale?: PageProps['locale']): string {
  const minorUnits = BigInt(amount);
  const absolute = minorUnits < 0n ? -minorUnits : minorUnits;
  const decimal = `${minorUnits < 0n ? '-' : ''}${absolute / 100n}.${(absolute % 100n).toString().padStart(2, '0')}`;
  return locale === 'ar' ? (arabicDecimal.format as typeof arabicDecimal.format & ((value: string) => string))(decimal) : decimal;
}

export function formatAccountingDate(date: string, locale: PageProps['locale']): string {
  if (locale === 'en') return date;
  const instant = new Date(date + 'T00:00:00Z');
  return Number.isFinite(instant.getTime()) && instant.toISOString().slice(0, 10) === date
    ? arabicDate.format(instant) : date;
}

export const labels = {
  en: {
    reason: 'Reason',
    accounts: 'Chart of Accounts', template: 'Initialize account template', tree: 'Tree', table: 'Table',
    search: 'Search', type: 'Account type', active: 'Active status', posting: 'Posting eligibility',
    all: 'All', activeYes: 'Active', inactive: 'Inactive', postingYes: 'Posting', summary: 'Summary',
    create: 'Create account', edit: 'Edit', deactivate: 'Deactivate', reactivate: 'Reactivate',
    delete: 'Delete', details: 'Details', code: 'Code', nameAr: 'Arabic name', nameEn: 'English name',
    parent: 'Parent account', subtype: 'Subtype', normalBalance: 'Normal balance',
    debit: 'Debit', credit: 'Credit', control: 'Control account', controlCategory: 'Control category',
    description: 'Description', save: 'Save', cancel: 'Cancel', noAccounts: 'No accounts found.',
    period: 'Period', status: 'Status', journals: 'Journal Entries', newJournal: 'New journal entry',
    entryDate: 'Entry date', effectiveDate: 'Accounting date', entryType: 'Entry type',
    reference: 'Reference', addLine: 'Add line', remove: 'Remove', duplicate: 'Duplicate',
    approve: 'Approve', post: 'Post', reverse: 'Reverse', returnForEditing: 'Return for editing',
    totalDebit: 'Total debit', totalCredit: 'Total credit', difference: 'Difference',
    saveDraft: 'Save draft', balance: 'Balanced', unbalanced: 'Unbalanced', noEntries: 'No journal entries.',
    integrity: 'Accounting Integrity', runCheck: 'Run integrity check', noIssues: 'No integrity issues detected.',
    severity: 'Severity', entity: 'Entity', remediation: 'Remediation', loading: 'Loading…',
    audit: 'Audit history', action: 'Action', timestamp: 'Timestamp', result: 'Result',
    settings: 'Accounting settings', approval: 'Mandatory approval', segregation: 'Segregation of duties',
  },
  ar: {
    reason: '\u0627\u0644\u0633\u0628\u0628',
    accounts: 'شجرة الحسابات', template: 'تهيئة قالب الحسابات', tree: 'شجرة', table: 'جدول',
    search: 'بحث', type: 'نوع الحساب', active: 'الحالة', posting: 'أهلية الترحيل',
    all: 'الكل', activeYes: 'نشط', inactive: 'غير نشط', postingYes: 'مرحّل', summary: 'ملخص',
    create: 'إنشاء حساب', edit: 'تعديل', deactivate: 'إلغاء التفعيل', reactivate: 'إعادة التفعيل',
    delete: 'حذف', details: 'التفاصيل', code: 'الكود', nameAr: 'الاسم بالعربية', nameEn: 'الاسم بالإنجليزية',
    parent: 'الحساب الأب', subtype: 'التصنيف', normalBalance: 'الرصيد الطبيعي',
    debit: 'مدين', credit: 'دائن', control: 'حساب مراقبة', controlCategory: 'فئة المراقبة',
    description: 'الوصف', save: 'حفظ', cancel: 'إلغاء', noAccounts: 'لا توجد حسابات.',
    period: 'الفترة', status: 'الحالة', journals: 'قيود اليومية', newJournal: 'قيد يومي جديد',
    entryDate: 'تاريخ القيد', effectiveDate: 'التاريخ المحاسبي', entryType: 'نوع القيد',
    reference: 'المرجع', addLine: 'إضافة سطر', remove: 'حذف', duplicate: 'نسخ',
    approve: 'اعتماد', post: 'ترحيل', reverse: 'عكس', returnForEditing: 'إعادة للتعديل',
    totalDebit: 'إجمالي المدين', totalCredit: 'إجمالي الدائن', difference: 'الفرق',
    saveDraft: 'حفظ المسودة', balance: 'متوازن', unbalanced: 'غير متوازن', noEntries: 'لا توجد قيود.',
    integrity: 'سلامة البيانات المحاسبية', runCheck: 'تشغيل فحص السلامة', noIssues: 'لا توجد مشاكل.',
    severity: 'الدرجة', entity: 'الكيان', remediation: 'الإجراء المقترح', loading: 'جارٍ التحميل…',
    audit: 'سجل التدقيق', action: 'الإجراء', timestamp: 'الوقت', result: 'النتيجة',
    settings: 'إعدادات المحاسبة', approval: 'الاعتماد الإلزامي', segregation: 'فصل الصلاحيات',
  },
} as const;

export type Copy = { [K in keyof (typeof labels)['en']]: string };

const arabicRequestErrors: Record<string, string> = {
  UNAUTHORIZED: 'انتهت الجلسة. سجّل الدخول مجدداً.',
  FORBIDDEN: 'ليست لديك الصلاحية اللازمة لهذا الإجراء.',
  VALIDATION_ERROR: 'تحقق من الحقول المدخلة وأعد المحاولة.',
  NOT_FOUND: 'السجل المطلوب غير موجود.',
  ALREADY_EXISTS: 'يوجد سجل بهذه البيانات بالفعل.',
  UNBALANCED_ENTRY: 'يجب أن يتساوى إجمالي المدين والدائن قبل الترحيل.',
  PERIOD_LOCKED: 'الفترة المحاسبية مقفلة ولا تقبل الترحيل.',
  PERIOD_CLOSED: 'الفترة المحاسبية مغلقة ولا تقبل الترحيل.',
  DUPLICATE_POSTING: 'سُجّل هذا الترحيل سابقاً.',
  SCAN_IN_PROGRESS: 'يوجد فحص جارٍ بالفعل.',
};

export function errorMessage(error: unknown, locale: PageProps['locale'] = 'en'): string {
  if (locale === 'ar') {
    if (error instanceof RequestError) {
      if (/version|entry changed/i.test(error.message)) return 'تغيّر القيد منذ فتحه. أعد تحميله قبل المحاولة مجدداً.';
      return arabicRequestErrors[error.code ?? ''] ?? 'تعذّر إكمال الطلب المحاسبي.';
    }
    if (error instanceof Error && /[\u0600-\u06ff]/.test(error.message)) return error.message;
    return 'تعذّر إكمال الطلب المحاسبي.';
  }
  return error instanceof Error ? error.message : 'Application request failed.';
}

export function StatusBadge({ status, label = status }: { status: string; label?: string }) {
  const classes = status === 'open' || status === 'posted' || status === 'active'
    ? 'bg-emerald-100 text-emerald-800 dark:bg-emerald-950 dark:text-emerald-200'
    : status === 'draft'
      ? 'bg-amber-100 text-amber-800 dark:bg-amber-950 dark:text-amber-200'
      : 'bg-slate-200 text-slate-700 dark:bg-slate-700 dark:text-slate-200';
  return <span className={`rounded-full px-2 py-1 text-xs font-medium ${classes}`}>{label}</span>;
}

