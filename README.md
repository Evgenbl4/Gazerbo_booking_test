# Gazebo Booking - Test Environment

This is a test environment for the Gazebo Booking application. This repository contains a separate instance of the application that can be used for testing new features without affecting the main application.

## Features

- Isolated test environment
- Separate Telegram bot integration
- Independent deployment on Cloudflare
- Testing of new functionality

## Getting Started

1. Clone this repository
2. Install dependencies: `npm install`
3. Run development server: `npm run dev`

## Deployment

This application is deployed to Cloudflare Pages and can be accessed through the test Telegram bot.

## Environment Variables

Create a `.env.local` file with the following variables:
- `NEXT_PUBLIC_SUPABASE_URL` - Supabase URL
- `SUPABASE_SECRET_KEY` - Supabase secret key
- `TELEGRAM_BOT_TOKEN` - Telegram bot token (test version)
- `TELEGRAM_GROUP_ID` - Telegram group ID
- `MAX_BOT_TOKEN` - MAX bot token

## Testing

The test environment includes:
- Test button for bypassing Telegram binding checks
- Isolated database connections
- Separate bot integration