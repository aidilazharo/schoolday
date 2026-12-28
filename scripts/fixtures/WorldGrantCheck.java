import com.schoolday.app.WorldGrant;
import java.security.*;
import java.util.Base64;
public class WorldGrantCheck {
    static long verify(String mode) throws Exception {
        KeyPairGenerator gen=KeyPairGenerator.getInstance("RSA");
        gen.initialize(2048);
        KeyPair key=gen.generateKeyPair();
        WorldGrant grant=new WorldGrant();
        long now=System.currentTimeMillis();
        String nonce=mode.equals("wrong")?new WorldGrant().challenge():grant.challenge();
        String message="world-offline-v1."+nonce+"."+now+"."+(now+(mode.equals("long")?60001:30000));
        Signature sig=Signature.getInstance("SHA256withRSA");
        sig.initSign(key.getPrivate());
        sig.update(message.getBytes(java.nio.charset.StandardCharsets.US_ASCII));
        String data=Base64.getEncoder().encodeToString(sig.sign());
        String pin=Base64.getEncoder().encodeToString(key.getPublic().getEncoded());
        if(mode.equals("tamper"))message=message.replace("offline","online");
        long result=grant.consume(pin,message,data,now+(mode.equals("expired")?30000:0));
        if(grant.consume(pin,message,data,now)!=0)throw new AssertionError("replay");
        return result;
    }
    public static void main(String[] args) throws Exception {
        if(verify("valid")!=30000)throw new AssertionError();
        for(String mode:new String[]{"wrong","long","tamper","expired"})if(verify(mode)!=0)throw new AssertionError(mode);
        System.out.println("Android WorldGrant valid, expiry, replay, wrong challenge, altered purpose and TTL passed");
    }
}
