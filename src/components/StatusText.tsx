interface StatusTextProps {
  status: string | null | undefined;
}

export function StatusText({ status }: StatusTextProps) {
  const value = (status || 'PENDING_VERIFICATION').toUpperCase();

  let colorClass = 'text-slate-600 dark:text-slate-400';
  let label = value.replace(/_/g, ' ');

  switch (value) {
    case 'ACTIVE':
    case 'COMPLETED':
    case 'APPROVED':
    case 'CREATE':
    case 'PRESENT':
    case 'SAFE':
    case 'SUCCESS':
    case 'QR_SCAN':
    case 'PUBLISHED':
    case 'PASS':
    case 'MARKED':
    case 'RESOLVED':
    case 'LOW':
    case 'COMMITTED':
    case 'UPDATED':
    case 'VERIFIED':
    case 'ELIGIBLE':
    case 'RECONCILED':
      colorClass = 'text-emerald-700 dark:text-emerald-400';
      break;
    case 'PENDING_VERIFICATION':
    case 'PENDING':
    case 'PREVIEW_READY':
    case 'UPDATE':
    case 'PROCESSING':
    case 'LATE':
    case 'WARNING':
    case 'SCHEDULED':
    case 'OD':
    case 'EXCUSED':
    case 'MANUAL':
    case 'DRAFT':
    case 'SUBMITTED':
    case 'UNDER_REVIEW':
    case 'EXEMPTED':
    case 'WITHHELD':
    case 'REVALUATION_PENDING':
    case 'MODERATE':
    case 'PROVISIONAL':
    case 'PENDING_MENTOR':
    case 'PENDING_HOD':
    case 'PENDING_FINAL_APPROVAL':
    case 'MENTOR_APPROVED':
    case 'HOD_APPROVED':
    case 'NEEDS_INFORMATION':
    case 'EXCEPTION_REQUIRED':
    case 'PENDING_DATA':
    case 'MANUAL_REVIEW_REQUIRED':
    case 'PENDING_RETRY':
      colorClass = 'text-amber-700 dark:text-amber-400';
      break;
    case 'SUSPENDED':
    case 'DEACTIVATED':
    case 'VALIDATION_FAILED':
    case 'REJECTED':
    case 'REJECT':
    case 'ROLLED_BACK':
    case 'ABSENT':
    case 'SHORTAGE':
    case 'EXPIRED':
    case 'FAIL':
    case 'HIGH':
    case 'FAILED':
    case 'INCOMPLETE':
    case 'NOT_ELIGIBLE':
    case 'BELOW_THRESHOLD':
      colorClass = 'text-rose-700 dark:text-rose-400';
      break;
    case 'SKIP':
    case 'CANCELLED':
    case 'INACTIVE':
    case 'CLOSED':
    case 'UNMARKED':
    case 'NOT_ENTERED':
    case 'LOCKED':
      colorClass = 'text-slate-500 dark:text-slate-400';
      break;
    case 'ADMIN_CORRECTION':
    case 'OFFICIAL_IMPORT':
    case 'REVALUATION_CORRECTION':
    case 'STUDSRM_CALCULATED':
      colorClass = 'text-indigo-700 dark:text-indigo-400';
      break;
  }

  label = label
    .toLowerCase()
    .replace(/\b\w/g, (ch) => ch.toUpperCase());

  return (
    <span className={`text-xs font-semibold tracking-tight whitespace-nowrap ${colorClass}`}>
      {label}
    </span>
  );
}
