'use strict';
const {test}=require('node:test');const assert=require('node:assert/strict');const {verifyClaims}=require('./verify-github-oidc.cjs');
const sha='a'.repeat(40),repo='vyracare/vyracare-app-dashboard-mfe',ref='refs/heads/experiment/native-federation-dashboard';
const good={iss:'https://token.actions.githubusercontent.com',aud:'sts.amazonaws.com',repository:repo,ref,sub:`repo:${repo}:ref:${ref}`,job_workflow_ref:`vyracare/vyracare-infra-pipes-angular/.github/workflows/ci-angular.yml@${sha}`,job_workflow_sha:sha,iat:1000,exp:1200};
test('accepts claims matching the exact experiment',()=>assert.ok(verifyClaims(good,sha,1100).workflowRef));
test('rejects changed issuer, audience, repository, ref, subject and workflow',()=>{for(const key of ['iss','aud','repository','ref','sub','job_workflow_ref','job_workflow_sha'])assert.throws(()=>verifyClaims({...good,[key]:'wrong'},sha,1100),/OIDC claim validation failed/)});
test('rejects expired or invalid tokens and workflow SHA',()=>{assert.throws(()=>verifyClaims({...good,exp:1000},sha,1100),/validity/);assert.throws(()=>verifyClaims({...good,iat:1300},sha,1100),/validity/);assert.throws(()=>verifyClaims(good,'main',1100),/SHA/)});

test('validates the isolated GitHub Environment and its branch',()=>{const env={...good,sub:'repo:'+repo+':environment:nf-oidc-pilot',environment:'nf-oidc-pilot'};assert.ok(verifyClaims(env,sha,1100,'environment').environment);assert.throws(()=>verifyClaims({...env,environment:'other'},sha,1100,'environment'),/environment/);assert.throws(()=>verifyClaims({...env,ref:'refs/heads/main'},sha,1100,'environment'),/ref/);assert.throws(()=>verifyClaims(good,sha,1100,'environment'),/subject|environment/)});
