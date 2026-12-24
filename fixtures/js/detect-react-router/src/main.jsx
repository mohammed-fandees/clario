import { createRoot } from 'react-dom/client';
import { BrowserRouter, Route, RouterProvider, Routes } from 'react-router-dom';
import { router } from './data-router.jsx';
import { Guard, Settings, Shell } from './pages.jsx';

function App() {
  return (
    <>
      <RouterProvider router={router} />
      <BrowserRouter>
        <Routes>
          <Route path="/settings" element={<Shell />}>
            <Route index element={<Settings />} />
            {isOn('beta') && (
              <Route
                path="profile/*"
                element={
                  <Guard>
                    <Settings tab="profile" />
                  </Guard>
                }
              />
            )}
          </Route>
        </Routes>
      </BrowserRouter>
    </>
  );
}

function isOn(flag) {
  return flag;
}

createRoot(document.getElementById('root')).render(<App />);
