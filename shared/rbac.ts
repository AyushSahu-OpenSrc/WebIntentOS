import type { ActorProfile, Permission, RoleId } from './types.ts';

export const ACTORS: Record<RoleId, ActorProfile> = {
  admin: {
    role: 'admin',
    name: 'Alex Chen',
    email: 'alex.chen@nexusops.io',
    title: 'Principal Ops Admin',
    badgeColor: 'indigo',
    maxRefundAmount: 500000,
    permissions: [
      'catalog:read',
      'catalog:compare',
      'payments:read',
      'payments:diagnose',
      'payments:flag',
      'payments:retry',
      'payments:refund',
      'reports:generate',
      'reports:export',
      'audit:read',
      'system:rollback',
    ],
  },
  finance_lead: {
    role: 'finance_lead',
    name: 'Priya Nair',
    email: 'priya.nair@nexusops.io',
    title: 'Finance Lead',
    badgeColor: 'emerald',
    maxRefundAmount: 50000,
    permissions: [
      'catalog:read',
      'catalog:compare',
      'payments:read',
      'payments:diagnose',
      'payments:flag',
      'payments:retry',
      'payments:refund',
      'reports:generate',
      'reports:export',
      'audit:read',
    ],
  },
  ops_analyst: {
    role: 'ops_analyst',
    name: 'Marcus Wu',
    email: 'marcus.wu@nexusops.io',
    title: 'Operations Analyst',
    badgeColor: 'amber',
    maxRefundAmount: 0,
    permissions: [
      'catalog:read',
      'catalog:compare',
      'payments:read',
      'payments:diagnose',
      'payments:flag',
      'payments:retry',
      'reports:generate',
      'audit:read',
    ],
  },
  viewer: {
    role: 'viewer',
    name: 'Elena Rostova',
    email: 'elena.rostova@nexusops.io',
    title: 'Compliance Auditor',
    badgeColor: 'slate',
    maxRefundAmount: 0,
    permissions: ['catalog:read', 'payments:read', 'audit:read'],
  },
};

export function hasPermission(role: RoleId, permission: Permission): boolean {
  return ACTORS[role].permissions.includes(permission);
}

export function getMissingPermissions(role: RoleId, required: Permission[]): Permission[] {
  const granted = new Set(ACTORS[role].permissions);
  return required.filter((perm) => !granted.has(perm));
}
