'use strict';

const { policyFor } = require('./native-shell-csp.cjs');

function routeWebShell(event) {
  const request = event.request;
  const uri = request.uri;
  if (request.method !== 'GET' && request.method !== 'HEAD') return request;
  if (/^\/(?:assets|media|shell-releases)(?:\/|$)/.test(uri)) return request;
  if (/^\/(?:[A-Za-z0-9_-]+\/)*[A-Za-z0-9_-]*$/.test(uri)) request.uri = '/index.html';
  return request;
}

function addWebShellHeaders(event, policy) {
  const response = event.response;
  const headers = response.headers;
  const contentType = headers['content-type'];
  const type = contentType ? contentType.value : '';
  if (/^text\/html(?:[;\s]|$)/i.test(type)) {
    headers['content-security-policy'] = { value: policy };
    headers['x-content-type-options'] = { value: 'nosniff' };
    headers['referrer-policy'] = { value: 'strict-origin-when-cross-origin' };
  }
  return response;
}

function edgeSources(environment) {
  return {
    route: routeWebShell.toString().replace('function routeWebShell(event)', 'function handler(event)') + '\n',
    response: addWebShellHeaders.toString().replace('function addWebShellHeaders(event, policy)', 'function handler(event)')
      .replace("  const response = event.response;", '  const policy = ' + JSON.stringify(policyFor(environment)) + ';\n  const response = event.response;') + '\n'
  };
}

module.exports = { edgeSources, routeWebShell, addWebShellHeaders };
