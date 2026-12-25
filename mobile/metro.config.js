// Expo's defaults with at most four transform workers. Metro starts seven on a ten-core Mac, and each keeps its heap
// until Metro stops.
const { getDefaultConfig } = require('expo/metro-config');

const config = getDefaultConfig(__dirname);
config.maxWorkers = Math.min(config.maxWorkers, 4);

module.exports = config;
