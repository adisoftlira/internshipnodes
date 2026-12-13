import type { AccountRole } from './AuthContext';

export function workspacePathForRole(role: AccountRole | null | undefined): string {
  switch (role) {
    case 'hostSupervisor': return '/organization';
    case 'universityCoordinator': return '/coordinator';
    case 'institutionAdmin': return '/institution-admin';
    case 'platformAdmin': return '/admin';
    default: return '/dashboard';
  }
}
