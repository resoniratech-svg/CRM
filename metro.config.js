const { getDefaultConfig } = require('expo/metro-config');

/** @type {import('expo/metro-config').MetroConfig} */
const config = getDefaultConfig(__dirname);

// Disable watchman because macOS permissions restrict watchman access in Downloads folder
config.resolver.useWatchman = false;

module.exports = config;
