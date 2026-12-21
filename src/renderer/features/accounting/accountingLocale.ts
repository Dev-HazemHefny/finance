import type { IntegrityResult } from '@shared/contracts/types';
import type { PageProps } from './accountingPresentation';

const auditActions: Record<string, [string, string]> = {
  account_create: ['Account created', 'إنشاء حساب'],
  account_update: ['Account updated', 'تعديل حساب'],
  account_reparent: ['Parent account changed', 'تغيير الحساب الأب'],
  account_delete: ['Account deleted', 'حذف حساب'],
  account_deactivate: ['Account deactivated', 'إلغاء تفعيل حساب'],
  account_reactivate: ['Account reactivated', 'إعادة تفعيل حساب'],
  account_template_initialize: ['Account template initialized', 'تهيئة قالب الحسابات'],
  fiscal_year_create: ['Fiscal year created', 'إنشاء سنة مالية'],
  fiscal_year_update: ['Fiscal year updated', 'تعديل سنة مالية'],
  period_create: ['Period created', 'إنشاء فترة محاسبية'],
  period_update: ['Period updated', 'تعديل فترة محاسبية'],
  period_delete: ['Period deleted', 'حذف فترة محاسبية'],
  period_generate: ['Periods generated', 'إنشاء الفترات المحاسبية'],
  period_open: ['Period opened', 'فتح فترة محاسبية'],
  period_locked: ['Period locked', 'قفل فترة محاسبية'],
  period_closed: ['Period closed', 'إغلاق فترة محاسبية'],
  journal_create: ['Draft created', 'إنشاء مسودة'],
  journal_update: ['Draft updated', 'تعديل مسودة'],
  journal_delete: ['Draft deleted', 'حذف مسودة'],
  journal_duplicate: ['Draft duplicated', 'نسخ مسودة'],
  journal_approve: ['Journal approved', 'اعتماد القيد'],
  journal_return_for_editing: ['Returned for editing', 'إعادة للتعديل'],
  journal_post: ['Journal posted', 'ترحيل القيد'],
  journal_reverse: ['Reversal requested', 'طلب العكس'],
  journal_reversal_requested: ['Reversal requested', 'طلب العكس'],
  setting_change: ['Setting changed', 'تعديل إعداد'],
  user_role_assignment: ['User roles assigned', 'تعيين أدوار المستخدم'],
};

export function auditActionLabel(action: string, locale: PageProps['locale']): string {
  return auditActions[action]?.[locale === 'ar' ? 1 : 0] ?? (locale === 'ar' ? 'إجراء مسجّل' : 'Recorded action');
}

const integrityDescriptionsAr: Record<string, string> = {
  invalid_journal_line: 'يجب أن يحتوي سطر القيد على مبلغ موجب في جانب واحد فقط.',
  posted_minimum_lines: 'يحتوي القيد المرحّل على أقل من سطرين صالحين.',
  posted_aggregate_overflow: 'تتجاوز مجاميع القيد المرحّل النطاق العددي الآمن.',
  posted_balance: 'مجاميع القيد المرحّل غير متطابقة.',
  fiscal_year_overlap: 'توجد سنوات مالية متداخلة.',
  period_overlap: 'توجد فترات محاسبية متداخلة.',
  fiscal_year_calendar: 'تواريخ السنة المالية غير صالحة.',
  period_calendar: 'تواريخ الفترة المالية أو ارتباطها بالسنة غير صالحة.',
  journal_period: 'تواريخ القيد أو ارتباطه بالفترة المالية غير صالحة.',
  account_level: 'مستوى الحساب المخزّن لا يطابق شجرة الحسابات.',
  account_hierarchy: 'توجد حلقة أو حساب أب مفقود في شجرة الحسابات.',
  account_classification: 'تصنيف الحساب غير صالح.',
  summary_account_posting: 'توجد حركات مرحّلة إلى حساب تجميعي.',
  control_reference: 'مرجع الحساب الفرعي في سطر القيد غير صالح.',
  unsafe_money: 'المبلغ خارج نطاق القيم الآمنة أو مخزّن بتنسيق غير صالح.',
  orphan_line: 'لا يوجد قيد مرتبط بهذا السطر.',
  duplicate_source: 'تم ترحيل مستند المصدر أكثر من مرة.',
  duplicate_reversal: 'يوجد أكثر من قيد عكسي للقيد الأصلي.',
  invalid_reversal: 'مبالغ القيد العكسي أو مراجعه لا تطابق القيد الأصلي.',
  journal_status_metadata: 'بيانات المستخدم أو توقيت العملية لا تتفق مع حالة القيد.',
  legacy_posted_metadata: 'بعض بيانات الترحيل التاريخية غير مكتملة.',
  foreign_keys: 'توجد مراجع غير صالحة بين سجلات قاعدة البيانات.',
};

const integrityRemediationAr: Record<string, string> = {
  fiscal_year_overlap: 'راجع حدود السنوات المالية قبل إجراء ترحيلات أخرى.',
  period_overlap: 'راجع حدود الفترات المحاسبية قبل إجراء ترحيلات أخرى.',
  account_level: 'تحقق من مستوى الحساب وفق شجرة الحسابات الفعلية.',
  account_hierarchy: 'راجع ارتباطات الحسابات وفق شجرة الحسابات المعتمدة.',
  account_classification: 'راجع تصنيف الحساب مع الحفاظ على الحركات التاريخية.',
  orphan_line: 'استعد المرجع الصحيح من نسخة احتياطية موثوقة.',
  foreign_keys: 'استعد السجلات المرجعية من نسخة احتياطية موثوقة.',
};

const entitiesAr: Record<IntegrityResult['entityType'], string> = {
  journal_entry: 'قيد يومية', journal_line: 'سطر قيد', fiscal_year: 'سنة مالية', fiscal_period: 'فترة محاسبية',
  account: 'حساب', source_document: 'مستند المصدر', database: 'قاعدة البيانات',
};

export function integrityLabels(finding: IntegrityResult, locale: PageProps['locale']) {
  if (locale === 'en') return {
    entity: finding.entityType.replace(/_/g, ' '), description: finding.description, remediation: finding.remediation,
  };
  return {
    entity: entitiesAr[finding.entityType],
    description: integrityDescriptionsAr[finding.check] ?? 'تتطلب نتيجة الفحص مراجعة.',
    remediation: integrityRemediationAr[finding.check] ?? 'احتفظ بالسجل وراجع أدلة العملية المحاسبية الأصلية.',
  };
}
