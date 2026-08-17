'use strict';

const chalk = require('chalk');

// Log a message with color and an IST timestamp.
// level: 'info' | 'success' | 'error' | 'progress'
function logMessage(message, level = 'info') {
  const timestamp = new Date().toLocaleString('en-US', { timeZone: 'Asia/Kolkata' });

  switch (level) {
    case 'success':
      console.log(chalk.green(`[✅ ${timestamp}] ${message}`));
      break;
    case 'error':
      console.log(chalk.red(`[❌ ${timestamp}] ${message}`));
      break;
    case 'progress':
      console.log(chalk.yellow(`[➡️ ${timestamp}] ${message}`));
      break;
    case 'info':
    default:
      console.log(chalk.blue(`[ℹ ${timestamp}] ${message}`));
      break;
  }
}

module.exports = { logMessage };
