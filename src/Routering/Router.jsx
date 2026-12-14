import React, { lazy, Suspense } from "react";
import { createBrowserRouter, RouterProvider } from "react-router-dom";
import Layout from "../Layout/Layout";
import ProtectedRoute from "./ProtectedRoute";
import Home from "../Pages/Home";
import {
  MenuPageSkeleton,
  ProductPageSkeleton,
  CheckoutPageSkeleton,
  AuthPageSkeleton,
  AdminPanelSkeleton,
} from "../Components/Skeletons";

const AllFood = lazy(() => import("../Pages/AllFood"));
const ProductItems = lazy(() => import("../Pages/ProductItems"));
const Checkout = lazy(() => import("../Pages/Checkout"));
const ManagerPanel = lazy(() => import("../ManagerPanel"));
const OwnerAdminPanel = lazy(() => import("../OwnerAdminPanel"));
const SignIn = lazy(() => import("../AdminAuthentication/Signin"));
const SignUp = lazy(() => import("../AdminAuthentication/Signup"));

const Loader = () => (
  <div className="fixed inset-0 z-[9999] grid place-items-center bg-white">
    <div className="size-14 animate-spin rounded-full border-4 border-red-100 border-t-[var(--color-primary-600)]" />
  </div>
);

const page = (Component, Skeleton = Loader) => (
  <Suspense fallback={<Skeleton />}>
    <Component />
  </Suspense>
);

const routes = createBrowserRouter([
  {
    element: <Layout />,
    children: [
      { path: "/", element: <Home /> },
      { path: "/allfood", element: page(AllFood, MenuPageSkeleton) },
      { path: "/allfood/:categoryId/:itemId", element: page(ProductItems, ProductPageSkeleton) },
      { path: "/checkout", element: page(Checkout, CheckoutPageSkeleton) },

      {
        path: "/owneradminpanel",
        element: (
          <ProtectedRoute role="owner">
            {page(OwnerAdminPanel, AdminPanelSkeleton)}
          </ProtectedRoute>
        ),
      },

      {
        path: "/managerpanel",
        element: (
          <ProtectedRoute role="manager">
            {page(ManagerPanel, AdminPanelSkeleton)}
          </ProtectedRoute>
        ),
      },

      { path: "/signup", element: page(SignUp, AuthPageSkeleton) },
      { path: "/signin", element: page(SignIn, AuthPageSkeleton) },
    ],
  },
]);

const Router = () => <RouterProvider router={routes} />;

export default Router;