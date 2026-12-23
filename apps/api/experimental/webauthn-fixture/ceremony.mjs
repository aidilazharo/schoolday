import {randomUUID} from 'node:crypto';
import {
  generateAuthenticationOptions,
  generateRegistrationOptions,
  verifyAuthenticationResponse,
  verifyRegistrationResponse,
} from '@simplewebauthn/server';

// Standalone fixture only. Never imported by the API or used to sign in.
export function createLocalPasskeyFixture(origin,clock=Date.now) {
  if(typeof origin!=='string'||!/^http:\/\/localhost:[1-9][0-9]{0,4}$/.test(origin)||
     !URL.canParse(origin)||new URL(origin).origin!==origin) {
    throw new Error('Expected a normalized HTTP localhost fixture origin with a port.');
  }
  const rpID='localhost';
  let phase='new',challenge,credential,userHandle,expiresAt;

  function consume(expected) {
    if(phase!==expected) throw new Error('Passkey fixture ceremony is unavailable.');
    phase='consumed';
  }

  return {
    async registrationOptions() {
      consume('new');
      try {
        const options=await generateRegistrationOptions({
          rpName:'Schoolday local fixture',rpID,
          userName:'synthetic-browser-fixture',
          userID:new TextEncoder().encode(randomUUID()),
          attestationType:'none',
          authenticatorSelection:{residentKey:'required',userVerification:'required'},
        });
        challenge=options.challenge;
        expiresAt=clock()+60_000;
        userHandle=options.user.id;
        phase='registration';
        return options;
      } catch {
        throw new Error('Passkey fixture registration options were not generated.');
      }
    },
    async verifyRegistration(response) {
      if(phase!=='registration') return false;
      consume('registration');
      const expectedChallenge=challenge;
      challenge=undefined;
      if(clock()>=expiresAt) return false;
      try {
        const result=await verifyRegistrationResponse({
          response,expectedChallenge,expectedOrigin:origin,expectedRPID:rpID,
          requireUserVerification:true,
        });
        if(clock()>=expiresAt||!result.verified||!result.registrationInfo?.credential) return false;
        credential=result.registrationInfo.credential;
        phase='registered';
        return true;
      } catch {
        return false;
      }
    },
    async authenticationOptions() {
      consume('registered');
      try {
        const options=await generateAuthenticationOptions({
          rpID,userVerification:'required',allowCredentials:[{id:credential.id}],
        });
        challenge=options.challenge;
        expiresAt=clock()+60_000;
        phase='authentication';
        return options;
      } catch {
        credential=undefined;
        throw new Error('Passkey fixture authentication options were not generated.');
      }
    },
    async verifyAuthentication(response) {
      if(phase!=='authentication') return false;
      consume('authentication');
      const expectedChallenge=challenge,registered=credential;
      challenge=undefined;
      credential=undefined;
      if(clock()>=expiresAt||response?.id!==registered.id||response.rawId!==registered.id||
         response.response?.userHandle!==userHandle) return false;
      try {
        const result=await verifyAuthenticationResponse({
          response,expectedChallenge,expectedOrigin:origin,expectedRPID:rpID,
          requireUserVerification:true,credential:registered,
        });
        return clock()<expiresAt&&result.verified===true;
      } catch {
        return false;
      }
    },
  };
}
