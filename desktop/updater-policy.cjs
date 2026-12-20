'use strict';
const path = require('node:path');
const os = require('node:os');

// Refuse automatic replacement of a versioned download, a system-installed
// executable, or a development session. The Ubuntu menu points to this name.
function canAutoUpdate({ platform, packaged, appImage, testMode = false, home = os.homedir() }) {
  return platform === 'linux' && packaged === true && !testMode &&
    typeof appImage === 'string' && path.isAbsolute(appImage) &&
    path.resolve(appImage) === path.resolve(home, 'Applications', 'Mon-Planning.AppImage');
}

function isPrerelease(version) {
  return typeof version === 'string' && /^\d+\.\d+\.\d+-[0-9A-Za-z.-]+$/.test(version);
}

function backupPath(appImage) {
  if (typeof appImage !== 'string' || !path.isAbsolute(appImage)) {
    throw new Error('Invalid AppImage path');
  }
  return `${appImage}.previous`;
}

module.exports = { canAutoUpdate, isPrerelease, backupPath };
