package com.schoolday.app;
import java.nio.charset.StandardCharsets;
import java.security.*;
import java.security.spec.X509EncodedKeySpec;
import java.util.Base64;

/** One use. No persistent grant, token or student identifier. */
public final class WorldGrant {
    private final String challenge;
    private boolean spent;
    public WorldGrant() {
        byte[] bytes = new byte[32];
        new SecureRandom().nextBytes(bytes);
        StringBuilder value = new StringBuilder();
        for (byte b : bytes) value.append(String.format(java.util.Locale.ROOT,"%02x",b));
        challenge = value.toString();
    }
    public String challenge() { return challenge; }
    public synchronized long consume(String pin, String message, String signature, long now) {
        if (spent) return 0;
        spent = true;
        try {
            if (!message.matches("world-offline-v1[.]"+challenge+"[.][0-9]{13}[.][0-9]{13}")) return 0;
            Signature verifier = Signature.getInstance("SHA256withRSA");
            verifier.initVerify(KeyFactory.getInstance("RSA").generatePublic(
                new X509EncodedKeySpec(Base64.getDecoder().decode(pin))));
            verifier.update(message.getBytes(StandardCharsets.US_ASCII));
            if (!verifier.verify(Base64.getDecoder().decode(signature))) return 0;
            String[] parts = message.split("[.]");
            long start = Long.parseLong(parts[2]), end = Long.parseLong(parts[3]);
            return start <= now && now < end && end-start <= 60000 ? end-now : 0;
        } catch (GeneralSecurityException | RuntimeException invalid) { return 0; }
    }
}
