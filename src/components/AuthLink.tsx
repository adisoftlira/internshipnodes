import { Link, useLocation, type LinkProps } from 'react-router-dom';
import type { ReactNode } from 'react';

type AuthLinkProps = Omit<LinkProps, 'to' | 'state'> & {
  to: string;
  children: ReactNode;
};

type AuthLocationState = {
  backgroundLocation?: ReturnType<typeof useLocation>;
  from?: string;
} | null;

export function AuthLink({ to, children, ...props }: AuthLinkProps) {
  const location = useLocation();
  const currentState = location.state as AuthLocationState;
  const backgroundLocation = currentState?.backgroundLocation || location;
  const from = `${backgroundLocation.pathname}${backgroundLocation.search}${backgroundLocation.hash}`;
  const target = new URL(to, window.location.origin);
  target.searchParams.set('modal', '1');
  const targetTo = `${target.pathname}${target.search}${target.hash}`;

  return <Link {...props} to={targetTo} state={{ backgroundLocation, from, modalHistoryEntry: true }}>{children}</Link>;
}
