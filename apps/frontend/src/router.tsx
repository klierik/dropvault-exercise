import type { RouteObject } from 'react-router';
import { Layout } from './app/Layout';
import { PurchasesPage } from './features/purchases/PurchasesPage';
import { GiftClaimPage } from './features/gift/GiftClaimPage';
import { CatalogPage } from './features/catalog/CatalogPage';
import { DropPage } from './features/drop/DropPage';
import { OrderReturnPage } from './features/checkout/OrderReturnPage';
import { ReservationPage } from './features/checkout/ReservationPage';
import { MyReservationsPage } from './features/reservations/MyReservationsPage';
import { LoginPage } from './features/auth/LoginPage';
import { ProtectedRoute } from './features/auth/ProtectedRoute';
import { RoleRoute } from './features/auth/RoleRoute';
import { NotFound } from './pages/NotFound';
import { AdminIndex } from './features/admin/AdminIndex';
import { CreateDropPage } from './features/admin/CreateDropPage';
import { DropsListPage } from './features/admin/DropsListPage';
import { DropStockPage } from './features/admin/DropStockPage';
import { OrderDetailPage } from './features/admin/OrderDetailPage';
import { OrdersPage } from './features/admin/OrdersPage';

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
          { path: 'reservations', element: <MyReservationsPage /> },
          { path: 'reservations/:id', element: <ReservationPage /> },
          { path: 'orders/:id/return', element: <OrderReturnPage /> },
          { path: 'purchases', element: <PurchasesPage /> },
          { path: 'gift/:token', element: <GiftClaimPage /> },
          {
            element: <RoleRoute role="admin" />,
            children: [
              { path: 'admin', element: <AdminIndex /> },
              { path: 'admin/drops', element: <DropsListPage /> },
              { path: 'admin/drops/new', element: <CreateDropPage /> },
              { path: 'admin/drops/:id', element: <DropStockPage /> },
              { path: 'admin/orders', element: <OrdersPage /> },
              { path: 'admin/orders/:id', element: <OrderDetailPage /> },
              { path: 'admin/*', element: <NotFound /> },
            ],
          },
        ],
      },
      { path: '*', element: <NotFound /> },
    ],
  },
];
