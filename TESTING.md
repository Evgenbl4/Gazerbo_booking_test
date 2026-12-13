# Testing Environment Documentation

This document describes the test environment setup for the Gazebo Booking application.

## Overview

The test environment is isolated from the main application to allow safe experimentation without affecting the production bot.

## Environment Setup

### 1. Switching Environments

To switch between test and main environments:

```bash
# Switch to test environment
npm run test-env

# Switch to main environment  
npm run main-env
```

### 2. Configuration Files

- `.env.local.test` - Test environment configuration with the new Telegram bot token
- `.env.local` - Main environment configuration (currently using production bot)

## Testing Features

### 1. Test Button Functionality

The application includes a test button that bypasses Telegram binding checks:
- Located at the bottom of the main page
- Toggles between "Enable test mode" and "Disable test mode"
- When enabled, allows full access to booking functionality without Telegram verification

### 2. Isolated Testing

- Uses separate database connections
- Separate Telegram bot integration
- Independent deployment configuration
- No impact on production services

## Deployment

The test environment is deployed to Cloudflare Pages and uses:
- New Telegram bot: `9007074914:AAFYgP0dne8Wpk8ZSFyyMkAoYBzPyxa3QjA`
- Isolated infrastructure
- Separate monitoring

## Usage Guidelines

1. Always test new features in the test environment first
2. Use the test button to bypass binding requirements during development
3. Ensure all changes work correctly before merging to main branch
4. Regularly sync with the main repository for updates

## Troubleshooting

### Common Issues

1. **Telegram bot not responding**: 
   - Verify the token in `.env.local.test`
   - Check if the bot is properly configured in Telegram

2. **Database connection issues**:
   - Ensure correct Supabase credentials
   - Verify database permissions

3. **Test button not working**:
   - Confirm environment is set to test mode
   - Check browser console for errors