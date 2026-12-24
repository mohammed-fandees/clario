import { lazy, Suspense } from 'react';
import { createBrowserRouter, Navigate } from 'react-router-dom';
import { Allow, Guard, Home, NotFound, Patient, Patients, Shell } from './pages.jsx';

const Reports = lazy(() => import('./lazy-page.jsx'));
const PATIENTS = '/patients';

const patientRoutes = [
  { index: true, element: <Patients /> },
  { path: ':patientId', Component: Patient },
];

export const router = createBrowserRouter([
  {
    element: <Shell />,
    children: [
      { path: '/', element: <Home /> },
      {
        path: PATIENTS,
        element: (
          <Guard>
            <Shell />
          </Guard>
        ),
        children: patientRoutes,
      },
      {
        path: '/reports',
        element: (
          <Guard>
            <Allow permission="reports">
              <Suspense fallback={<NotFound />}>
                <Reports />
              </Suspense>
            </Allow>
          </Guard>
        ),
      },
      { path: '/old', element: <Navigate to="/" /> },
      { path: '*', element: <NotFound /> },
    ],
  },
]);
