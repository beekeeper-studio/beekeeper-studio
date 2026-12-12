const cp = require('child_process')
const fs = require('fs')

function isEmpty(value) {
  return !value || !value.length
}

// Windows PE files (exe, dll, Windows .node addons) start with "MZ".
// Some packages ship .node binaries for every platform (eg snowflake-sdk's
// minicore), and jsign rejects the macOS/Linux ones.
function isPortableExecutable(file) {
  const fd = fs.openSync(file, 'r')
  try {
    const header = Buffer.alloc(2)
    fs.readSync(fd, header, 0, 2, 0)
    return header.toString('latin1') === 'MZ'
  } finally {
    fs.closeSync(fd)
  }
}

exports.default = async function (configuration) {
  if (!isPortableExecutable(configuration.path)) {
    console.log(`build/sign.js: Skipping non-Windows binary ${configuration.path}`);
    return null;
  }

  // jsign --keystore: the KMS keyRing resource path
  // (projects/<project>/locations/<loc>/keyRings/<ring>)
  const keyring = process.env.GCP_KMS_KEYRING;
  // jsign --alias: the KMS key name, optionally with a /cryptoKeyVersions/<n> suffix
  const key = process.env.GCP_KMS_KEY;
  // jsign --certfile: KMS holds only the private key, so the public EV
  // certificate chain (PEM/P7B) must be supplied separately
  const certFile = process.env.WIN_CERT_FILE;
  const jsignJar = process.env.JSIGN_JAR || 'jsign.jar';

  // this way we don't have to sign EVERY build
  if (isEmpty(keyring) || isEmpty(key) || isEmpty(certFile)) {
    console.warn(`build/sign.js: Cannot sign exe, no GCP_KMS_KEYRING/GCP_KMS_KEY/WIN_CERT_FILE provided for ${configuration.path}`);
    return null;
  }

  // Sectigo's RFC3161 timestamp server with SHA-256, per their code signing docs.
  const timeserver = "http://timestamp.sectigo.com"

  // GCP OAuth access token produced by the google-github-actions/auth step
  // (token_format: access_token). Valid for an hour, well within build time.
  const token = process.env.GCP_ACCESS_TOKEN;

  // jsign signs via Google Cloud KMS (GOOGLECLOUD storetype). The private key
  // never leaves KMS; only the public certificate chain is read from --certfile.
  const command = [
    'java', '-jar', `"${jsignJar}"`,
    '--storetype', 'GOOGLECLOUD',
    '--storepass', `"${token}"`,
    '--keystore', keyring,
    '--alias', key,
    '--certfile', `"${certFile}"`,
    '--tsaurl', timeserver,
    '--tsmode', 'RFC3161',
    '--alg', 'SHA-256',
  ]

  // throws an error if non-0 exit code, that's what we want.
  cp.execSync(
    `${command.join(" ")} "${configuration.path}"`,
    {
      stdio: "inherit"
    }
  );
};
