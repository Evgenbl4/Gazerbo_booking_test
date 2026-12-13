// Script to switch between development environments
const fs = require('fs');
const path = require('path');

const args = process.argv.slice(2);
const environment = args[0];

if (!environment) {
  console.log('Usage: node scripts/switch-env.js [test|main]');
  process.exit(1);
}

const envFiles = {
  test: '.env.local.test',
  main: '.env.local'
};

if (!envFiles[environment]) {
  console.log('Invalid environment. Use "test" or "main"');
  process.exit(1);
}

const sourceFile = envFiles[environment];
const targetFile = '.env.local';

try {
  // Check if source file exists
  if (fs.existsSync(sourceFile)) {
    // Copy test environment file to .env.local
    fs.copyFileSync(sourceFile, targetFile);
    console.log(`Switched to ${environment} environment`);
  } else {
    console.log(`Environment file ${sourceFile} not found`);
    process.exit(1);
  }
} catch (error) {
  console.error('Error switching environments:', error);
  process.exit(1);
}