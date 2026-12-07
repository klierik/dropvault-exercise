import type { UserRole } from '@dropvault/contracts';
import { SetMetadata } from '@nestjs/common';

export const IS_PUBLIC = 'auth:isPublic';
export const ROLES = 'auth:roles';

/** Opts a route or controller out of the global JwtGuard. Every use states why in a comment. */
export const Public = () => SetMetadata(IS_PUBLIC, true);

/** Only these roles pass RolesGuard. Required on every admin/* controller. */
export const Roles = (...roles: UserRole[]) => SetMetadata(ROLES, roles);
