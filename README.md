# Gazebo Booking System

A booking system for gazebos with Telegram and MAX platform integration.

## Features

- Platform detection (Telegram/MAX)
- User authentication via WebApp API
- Membership management (flat/apartment connection)
- Calendar-based booking system
- Admin panel access
- Booking management (view, cancel)
- Access code generation and display
- Responsive mobile UI

## Technologies Used

- Next.js 14 (React framework)
- TypeScript
- Tailwind CSS
- React hooks for state management
- Telegram WebApp API integration
- MAX platform API integration

## Project Structure

```
src/
├── app/
│   ├── page.tsx              # Main booking page
│   ├── profile/
│   │   └── page.tsx          # User profile page
│   └── admin/
│       └── page.tsx          # Admin panel page
├── components/
│   ├── BookingCalendar.tsx   # Calendar component
│   ├── BookingForm.tsx       # Booking form component
│   └── AccessInfo.tsx        # Access information component
└── lib/
    ├── api.ts                # API client functions
    └── types.ts              # TypeScript types
```

## Installation

1. Clone the repository
2. Install dependencies:
```bash
npm install
```
3. Run the development server:
```bash
npm run dev
```

## Deployment

The application is designed to be deployed as a Next.js application with support for both Telegram WebApp and MAX platform integrations.

## API Endpoints

- `/api/bookings` - Get bookings data
- `/api/bookings/cancel` - Cancel booking
- `/api/telegram` - Telegram authentication
- `/api/max/auth` - MAX authentication
- `/api/max/bookings` - MAX bookings
- `/api/max/bookings/cancel` - MAX cancel booking
- `/api/max/access-info` - MAX access information
- `/api/unit` - Unit connection management
- `/api/admin/check` - Admin check endpoint

## License

This project is licensed under the MIT License.