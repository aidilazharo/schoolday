// Validate the encoded envelope, not its authentication tag. The existing
// cryptographic open operation remains responsible for authenticity.
export function isEncryptedEnvelope(value:unknown):value is string {
 return typeof value==='string' && value.length>=58 && value.length<=8248 &&
  value.length%2===0 && !/[^0-9a-f]/.test(value);
}
