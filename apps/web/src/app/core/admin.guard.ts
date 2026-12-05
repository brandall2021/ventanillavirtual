import { inject } from '@angular/core';
import { Router } from '@angular/router';
import { catchError, map, of } from 'rxjs';
import { AuthService } from './auth.service';

export const adminGuard = () => {
  const auth = inject(AuthService);
  const router = inject(Router);
  return auth.me().pipe(
    map((user) => user.roles?.some((role) => role === 'SUPERADMIN' || role === 'ADMIN_FACE')
      ? true : router.createUrlTree(['/'])),
    catchError(() => of(router.createUrlTree(['/login']))),
  );
};
