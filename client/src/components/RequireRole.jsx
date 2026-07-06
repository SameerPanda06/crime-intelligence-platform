import { Navigate, useOutletContext } from 'react-router-dom';

/**
 * Route guard: renders children only if the logged-in user's role is in
 * `roles`. Otherwise redirects to the app home. Because the backend also
 * enforces roles (requireRole middleware), this is defense-in-depth for the
 * UI - hiding pages a role should not see, even via direct URL entry.
 */
export default function RequireRole({ roles, children }) {
    const { user } = useOutletContext() || {};
    if (!user || !roles.includes(user.role)) {
        return <Navigate to="/" replace />;
    }
    return children;
}