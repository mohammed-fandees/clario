class Audit {
  on(event, handler) {
    return [event, handler];
  }
}

const audit = new Audit();

export function onAuditSignup() {}

audit.on('signup', onAuditSignup);
