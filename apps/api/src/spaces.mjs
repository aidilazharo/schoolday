import { S3Client, ListObjectsV2Command, PutObjectCommand, GetObjectCommand, DeleteObjectCommand, HeadObjectCommand } from '@aws-sdk/client-s3';
import { getSignedUrl } from '@aws-sdk/s3-request-presigner';

export function spacesConfig(env){
  const region=env.SPACES_REGION;
  const bucket=env.SPACES_BUCKET;
  const endpoint=env.SPACES_ENDPOINT;
  if(typeof region!=='string'||!/^[a-z]{3}\d$/.test(region)||endpoint!=='https://'+region+'.digitaloceanspaces.com'||
     typeof bucket!=='string'||!/^[a-z0-9][a-z0-9-]{1,61}[a-z0-9]$/.test(bucket)||
     !env.SPACES_ACCESS_KEY_ID||!env.SPACES_SECRET_ACCESS_KEY)throw Error('Invalid Spaces configuration');
  return {region,bucket,endpoint,credentials:{accessKeyId:env.SPACES_ACCESS_KEY_ID,secretAccessKey:env.SPACES_SECRET_ACCESS_KEY}};
}
export function createSpaces(config){
  // DigitalOcean determines the physical region from the endpoint.
  const client=new S3Client({region:'us-east-1',endpoint:config.endpoint,credentials:config.credentials,
    maxAttempts:1,requestChecksumCalculation:'WHEN_REQUIRED',responseChecksumValidation:'WHEN_REQUIRED'});
  const bucket=config.bucket;
  const call=command=>client.send(command,{abortSignal:AbortSignal.timeout(12000)});
  return {
    async probe(){await call(new ListObjectsV2Command({Bucket:bucket,Prefix:'schoolday/quarantine/',MaxKeys:1}));},
    async put(key,data){await call(new PutObjectCommand({Bucket:bucket,Key:key,Body:data,ContentLength:data.length,
      ContentType:'application/octet-stream',ACL:'private',CacheControl:'no-store'}));},
    async head(key){const result=await call(new HeadObjectCommand({Bucket:bucket,Key:key}));return {size:result.ContentLength};},
    async getSmall(key){const result=await call(new GetObjectCommand({Bucket:bucket,Key:key}));return Buffer.from(await result.Body.transformToByteArray());},
    async remove(key){await call(new DeleteObjectCommand({Bucket:bucket,Key:key}));},
    async signedDownload(key,type){return getSignedUrl(client,new GetObjectCommand({Bucket:bucket,Key:key,
      ResponseContentType:['video/mp4','image/jpeg','image/png'].includes(type)?type:'application/octet-stream',ResponseContentDisposition:['video/mp4','image/jpeg','image/png'].includes(type)?'inline':'attachment',
      ResponseCacheControl:'private, no-store'}),{expiresIn:60});},
    close(){client.destroy()}
  };
}
