/**
 * Runs after `npx cap add android` / `npx cap sync android`.
 * Capacitor regenerates/keeps these files, so permissions and minSdkVersion
 * have to be (re)applied here rather than hand-edited once and forgotten.
 *
 * - Adds storage permissions so the app can read a .gguf file from
 *   /sdcard/Download (or wherever the user points it).
 * - Raises minSdkVersion, since llama-cpp-pro's native libs need a newer NDK
 *   baseline than Capacitor's default template.
 *
 * Safe to run multiple times: every edit checks for the existing string
 * before inserting anything.
 */
const fs = require('fs');
const path = require('path');

const manifestPath = path.join(__dirname, '..', 'android', 'app', 'src', 'main', 'AndroidManifest.xml');
const variablesPath = path.join(__dirname, '..', 'android', 'variables.gradle');

const MIN_SDK = 26;

const PERMISSIONS = [
  '<uses-permission android:name="android.permission.READ_EXTERNAL_STORAGE" android:maxSdkVersion="32" />',
  '<uses-permission android:name="android.permission.WRITE_EXTERNAL_STORAGE" android:maxSdkVersion="29" />',
  '<uses-permission android:name="android.permission.MANAGE_EXTERNAL_STORAGE" tools:ignore="ScopedStorage" />',
  '<uses-permission android:name="android.permission.POST_NOTIFICATIONS" />'
];

function patchManifest() {
  if (!fs.existsSync(manifestPath)) {
    console.log('[patch-android] AndroidManifest.xml not found yet — run after `npx cap add android`.');
    return;
  }
  let xml = fs.readFileSync(manifestPath, 'utf8');

  if (!xml.includes('xmlns:tools=')) {
    xml = xml.replace(
      /<manifest ([^>]*)>/,
      (m, attrs) => `<manifest ${attrs} xmlns:tools="http://schemas.android.com/tools">`
    );
  }

  let changed = false;
  PERMISSIONS.forEach((perm) => {
    const nameMatch = perm.match(/android:name="([^"]+)"/)[1];
    if (!xml.includes(nameMatch)) {
      xml = xml.replace('<manifest', `<!--PLACEHOLDER-->\n<manifest`); // no-op guard, replaced below
      xml = xml.replace(/(<manifest[^>]*>)/, `$1\n    ${perm}`);
      changed = true;
    }
  });
  xml = xml.replace(/<!--PLACEHOLDER-->\n/g, '');

  if (changed) {
    fs.writeFileSync(manifestPath, xml, 'utf8');
    console.log('[patch-android] Storage permissions added to AndroidManifest.xml');
  } else {
    console.log('[patch-android] Permissions already present, nothing to do.');
  }
}

function patchVariables() {
  if (!fs.existsSync(variablesPath)) {
    console.log('[patch-android] variables.gradle not found yet — run after `npx cap add android`.');
    return;
  }
  let g = fs.readFileSync(variablesPath, 'utf8');
  const before = g;
  g = g.replace(/minSdkVersion\s*=\s*\d+/, `minSdkVersion = ${MIN_SDK}`);
  if (g !== before) {
    fs.writeFileSync(variablesPath, g, 'utf8');
    console.log(`[patch-android] minSdkVersion set to ${MIN_SDK}`);
  } else {
    console.log('[patch-android] minSdkVersion already set or pattern not found — check variables.gradle manually.');
  }
}

patchManifest();
patchVariables();
