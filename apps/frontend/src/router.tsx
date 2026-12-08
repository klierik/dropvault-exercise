import type { RouteObject } from 'react-router';
import { Layout } from './app/Layout';
import { Placeholder } from './app/Placeholder';
import { PurchasesPage } from './features/purchases/PurchasesPage';
import { GiftClaimPage } from './features/gift/GiftClaimPage';
import { CatalogPage } from './features/catalog/CatalogPage';
import { DropPage } from './features/drop/DropPage';
import { OrderReturnPage } from './features/checkout/OrderReturnPage';
import { ReservationPage } from './features/checkout/ReservationPage';
import { LoginPage } from './features/auth/LoginPage';
import { ProtectedRoute } from './features/auth/ProtectedRoute';
import { RoleRoute } from './features/auth/RoleRoute';
import { NotFound } from './pages/NotFound';

export const routes: RouteObject[] = [
  {
    element: <Layout />,
    children: [
      { index: true, element: <CatalogPage /> },
      { path: 'drops/:id', element: <DropPage /> },
      { path: 'login', element: <LoginPage /> },
      {
        element: <ProtectedRoute />,
        children: [
          { path: 'reservations/:id', element: <ReservationPage /> },
          { path: 'orders/:id/return', element: <OrderReturnPage /> },
          { path: 'purchases', element: <PurchasesPage /> },
          { path: 'gift/:token', element: <GiftClaimPage /> },
          {
            element: <RoleRoute role="admin" />,
            children: [{ path: 'admin/*', element: <Placeholder title="Back office" /> }],
          },
        ],
      },
      { path: '*', element: <NotFound /> },
    ],
  },
];
