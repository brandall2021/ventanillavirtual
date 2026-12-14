import { Routes } from '@angular/router';

import { authGuard } from './core/auth.guard';
import { adminGuard } from './core/admin.guard';
import { dashboardGuard } from './core/dashboard.guard';

export const routes: Routes = [
  // La ruta más específica primero para evitar ambigüedad de prefijos.
  { path: 'login/local', loadComponent: () => import('./features/login/local-login.component').then((m) => m.LocalLoginComponent) },
  { path: 'login', loadComponent: () => import('./features/login/login.component').then((m) => m.LoginComponent) },
  { path: '', canActivate: [authGuard], loadComponent: () => import('./layout/shell.component').then((m) => m.ShellComponent),
    children: [
      { path: 'indicadores', canActivate: [dashboardGuard],
        loadComponent: () => import('./features/dashboard/dashboard.component').then((m) => m.DashboardComponent) },
      { path: 'conocimiento',
        loadComponent: () => import('./features/faq/faq-published.component').then((m) => m.FaqPublishedComponent) },
      { path: 'administracion/faq', canActivate: [adminGuard],
        loadComponent: () => import('./features/faq/faq-admin.component').then((m) => m.FaqAdminComponent) },
      { path: 'solicitudes', loadComponent: () => import('./features/requests/requests-list.component').then((m) => m.RequestsListComponent) },
      { path: 'solicitudes/nueva', loadComponent: () => import('./features/requests/request-create.component').then((m) => m.RequestCreateComponent) },
      { path: 'solicitudes/:id', loadComponent: () => import('./features/requests/request-detail.component').then((m) => m.RequestDetailComponent) },
      { path: 'administracion/usuarios', canActivate: [adminGuard],
        loadComponent: () => import('./features/admin/users.component').then((m) => m.UsersComponent) },
      { path: 'administracion/areas', canActivate: [adminGuard],
        loadComponent: () => import('./features/admin/departments.component').then((m) => m.DepartmentsComponent) },
      { path: 'administracion/equipos', canActivate: [adminGuard],
        loadComponent: () => import('./features/admin/teams.component').then((m) => m.TeamsComponent) },
      { path: 'administracion/categorias', canActivate: [adminGuard],
        loadComponent: () => import('./features/admin/categories.component').then((m) => m.CategoriesComponent) },
    ],
  },
  { path: '**', redirectTo: '' },
];
