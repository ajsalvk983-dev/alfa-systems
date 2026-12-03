# API Documentation

> Frontend contract snapshot, derived from the current frontend README. The backend repository was not accessible under a unique GitHub address, so confirm all contracts against backend source before changing them.

Base URL: configured in `api.js`. Authentication behavior is implemented in `auth.js`.

| Endpoint | Method | Auth | Purpose |
| --- | --- | --- | --- |
| `/api/health` | GET | No | Health check |
| `/api/products` | GET | No | Product catalogue |
| `/api/auth/me` | GET | Yes | Current customer |
| `/api/auth/login`, `/signup`, `/logout` | POST | Varies | Session lifecycle |
| `/api/auth/wishlist` | GET, POST | Yes | Wishlist |
| `/api/auth/wishlist/:productId` | DELETE | Yes | Remove wishlist item |
| `/api/auth/addresses` | GET, POST | Yes | Addresses |
| `/api/auth/addresses/:id` | PUT, DELETE | Yes | Address update/removal |
| `/api/auth/service-requests` | GET, POST | Yes | Service requests |
| `/api/auth/password` | PATCH | Yes | Change password |
| `/api/auth/forgot-password`, `/reset-password` | POST | Varies | Password reset |
| `/api/auth/verify-email` | GET | Varies | Verify email |
| `/api/auth/resend-verification` | POST | Yes | Resend verification |
| `/api/admin/check` | GET | Admin header | Admin validation |
| `/api/admin/products` | GET, POST | Admin header | Product admin |
| `/api/orders` | POST | Yes | Create order |

## Contract-change checklist
- Link the backend and frontend issues/PRs.
- Specify request/response examples, errors, auth, validation, and backwards compatibility.
- Keep the old contract until both releases are compatible, or plan a coordinated human-approved release.
