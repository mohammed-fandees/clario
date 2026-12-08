function fetchUser() {
  return Promise.resolve({});
}

function show(user) {
  return user;
}

function report(error) {
  return error;
}

export function load() {
  return fetchUser()
    .then(show)
    .catch((error) => report(error))
    .finally(() => {});
}
