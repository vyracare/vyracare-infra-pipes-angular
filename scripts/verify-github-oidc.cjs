'use strict';
// Validates selected claims received over GitHub runner's OIDC endpoint. No JWT is printed or persisted.
const expectedRepository='vyracare/vyracare-app-dashboard-mfe';
const expectedRef='refs/heads/experiment/native-federation-dashboard';
const workflow='vyracare/vyracare-infra-pipes-angular/.github/workflows/ci-angular.yml';
function verifyClaims(claims,workflowSha,now=Math.floor(Date.now()/1000),mode='branch'){
 if(!/^[a-f0-9]{40}$/.test(workflowSha||''))throw Error('Invalid workflow SHA');
 if(!['branch','environment'].includes(mode))throw Error('Invalid OIDC verification mode');
 const checks={
  issuer:claims.iss==='https://token.actions.githubusercontent.com',
  audience:claims.aud==='sts.amazonaws.com',
  repository:claims.repository===expectedRepository,
  ref:claims.ref===expectedRef,
  subject:claims.sub===(mode==='environment'?`repo:${expectedRepository}:environment:nf-oidc-pilot`:`repo:${expectedRepository}:ref:${expectedRef}`),
  environment:mode==='environment'?claims.environment==='nf-oidc-pilot':!claims.environment,
  workflowRef:claims.job_workflow_ref===`${workflow}@${workflowSha}`,
  workflowSha:claims.job_workflow_sha===workflowSha,
  validity:typeof claims.iat==='number' && typeof claims.exp==='number' && claims.iat<=now+60 && claims.exp>now
 };
 const failed=Object.entries(checks).filter(([,ok])=>!ok).map(([name])=>name);
 if(failed.length)throw Error(`OIDC claim validation failed: ${failed.join(', ')}`);
 return checks;
}
async function run(){
 const requestUrl=process.env.ACTIONS_ID_TOKEN_REQUEST_URL,requestToken=process.env.ACTIONS_ID_TOKEN_REQUEST_TOKEN,sha=process.env.EXPECTED_WORKFLOW_SHA;
 if(!requestUrl||!requestToken||!sha)throw Error('GitHub OIDC request context missing');
 const url=new URL(requestUrl);
 if(url.protocol!=='https:' || !(url.hostname==='actions.githubusercontent.com'||url.hostname.endsWith('.actions.githubusercontent.com')) || url.username || url.password)throw Error('Unexpected GitHub OIDC endpoint');
 url.searchParams.set('audience','sts.amazonaws.com');
 let response;
 try{response=await fetch(url,{headers:{Authorization:`bearer ${requestToken}`,Accept:'application/json'},redirect:'error',signal:AbortSignal.timeout(10000)})}catch{throw Error('GitHub OIDC request failed')}
 if(!response.ok)throw Error(`GitHub OIDC request returned HTTP ${response.status}`);
 let data;try{data=await response.json()}catch{throw Error('Invalid GitHub OIDC response')}
 if(typeof data.value!=='string'||data.value.split('.').length!==3)throw Error('Invalid GitHub OIDC token structure');
 let claims;try{claims=JSON.parse(Buffer.from(data.value.split('.')[1],'base64url').toString('utf8'))}catch{throw Error('Invalid GitHub OIDC claims')}
 verifyClaims(claims,sha,Math.floor(Date.now()/1000),process.env.EXPECTED_OIDC_MODE||'branch');console.log('OIDC pilot claims match expected repository, ref, audience and reusable workflow.');
}
if(require.main===module)run().catch(e=>{console.error(e.message);process.exitCode=1});
module.exports={verifyClaims};
