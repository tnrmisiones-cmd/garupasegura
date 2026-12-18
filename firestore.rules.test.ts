// Security rule verification scenarios (aligned with security_spec.md Dirty Dozen)
export const dirtyDozenCases = [
  { name: 'Shadow field injection on reports_exact', collection: 'reports_exact', expected: 'PERMISSION_DENIED' },
  { name: 'Self-assigned admin role on roles', collection: 'roles', expected: 'PERMISSION_DENIED' },
  { name: 'Unverified email admin spoof', collection: 'roles', expected: 'PERMISSION_DENIED' },
  { name: 'Public harassment report leak on reports_public', collection: 'reports_public', expected: 'PERMISSION_DENIED' },
  { name: 'Unmoderated public report creation by neighbor', collection: 'reports_public', expected: 'PERMISSION_DENIED' },
  { name: 'Unauthorized list on reports_exact', collection: 'reports_exact', expected: 'PERMISSION_DENIED' },
  { name: 'Unauthorized list on panic_alerts', collection: 'panic_alerts', expected: 'PERMISSION_DENIED' },
  { name: 'Cancel token mismatch on panic_alerts', collection: 'panic_alerts', expected: 'PERMISSION_DENIED' },
  { name: 'Cross-user read on commerce_requests', collection: 'commerce_requests', expected: 'PERMISSION_DENIED' },
  { name: 'Collection list scraping on accompany_sessions', collection: 'accompany_sessions', expected: 'PERMISSION_DENIED' },
  { name: 'Oversized document ID poisoning', collection: 'reports_exact', expected: 'PERMISSION_DENIED' },
  { name: 'Immutable audit_logs modification', collection: 'audit_logs', expected: 'PERMISSION_DENIED' },
] as const;
