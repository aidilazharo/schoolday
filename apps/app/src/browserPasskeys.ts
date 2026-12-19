// Local WebAuthn browser adapter (W3C WebAuthn Level 3). No server verification.
type BrowserPublicKeyCredential = {
  prototype?: Pick<PublicKeyCredential,'toJSON'>;
  parseCreationOptionsFromJSON?: typeof PublicKeyCredential.parseCreationOptionsFromJSON;
  parseRequestOptionsFromJSON?: typeof PublicKeyCredential.parseRequestOptionsFromJSON;
};

export type BrowserPasskeyEnvironment = {
  isSecureContext: boolean;
  credentials?: Pick<CredentialsContainer,'create'|'get'>;
  publicKeyCredential?: BrowserPublicKeyCredential;
};

export type UnverifiedBrowserPasskey = {
  verified: false;
  response: PublicKeyCredentialJSON;
};

function defaultEnvironment(): BrowserPasskeyEnvironment {
  return {
    isSecureContext: globalThis.isSecureContext===true,
    credentials: globalThis.navigator?.credentials,
    publicKeyCredential: globalThis.PublicKeyCredential,
  };
}

export function browserPasskeysSupported(environment=defaultEnvironment()): boolean {
  const {credentials,publicKeyCredential:key}=environment;
  return environment.isSecureContext===true&&
    typeof credentials?.create==='function'&&typeof credentials.get==='function'&&
    typeof key?.parseCreationOptionsFromJSON==='function'&&
    typeof key.parseRequestOptionsFromJSON==='function'&&
    typeof key.prototype?.toJSON==='function';
}

function checkAborted(signal?: AbortSignal) {
  if(signal?.aborted) throw new DOMException('Passkey request cancelled.','AbortError');
}

function notCompleted() {
  return new DOMException('Passkey request was not completed.','NotAllowedError');
}

function publicKeyResponse(credential: Credential|null): credential is PublicKeyCredential {
  return credential?.type==='public-key'&&
    'toJSON' in credential&&typeof credential.toJSON==='function';
}

async function browserPasskey(
  environment: BrowserPasskeyEnvironment,
  signal: AbortSignal|undefined,
  request: (key: Required<BrowserPublicKeyCredential>, credentials: Pick<CredentialsContainer,'create'|'get'>)=>Promise<Credential|null>,
): Promise<UnverifiedBrowserPasskey> {
  checkAborted(signal);
  if(!browserPasskeysSupported(environment)) {
    throw new DOMException('Browser passkeys are not supported in this context.','NotSupportedError');
  }
  try {
    // Both values and all called methods were checked above.
    const credential=await request(environment.publicKeyCredential as Required<BrowserPublicKeyCredential>,environment.credentials!);
    checkAborted(signal);
    if(!publicKeyResponse(credential)) throw notCompleted();
    const response=credential.toJSON();
    if(!response||typeof response!=='object'||response.type!=='public-key') throw notCompleted();
    checkAborted(signal);
    return {verified:false,response};
  } catch {
    checkAborted(signal);
    throw notCompleted();
  }
}

export function createBrowserPasskey(
  options: PublicKeyCredentialCreationOptionsJSON,
  signal?: AbortSignal,
  environment=defaultEnvironment(),
): Promise<UnverifiedBrowserPasskey> {
  return browserPasskey(environment,signal,(key,credentials)=>
    credentials.create({publicKey:key.parseCreationOptionsFromJSON(options),signal}));
}

export function getBrowserPasskey(
  options: PublicKeyCredentialRequestOptionsJSON,
  signal?: AbortSignal,
  environment=defaultEnvironment(),
): Promise<UnverifiedBrowserPasskey> {
  return browserPasskey(environment,signal,(key,credentials)=>
    credentials.get({publicKey:key.parseRequestOptionsFromJSON(options),signal}));
}
