// SERVICE_NAME kullanan mevcut Docker ve npm komutları için.
switch (process.env.SERVICE_NAME ?? "registry") {
  case "registry": void import("./registry/server.js"); break;
  case "personal": void import("./personal-agent/server.js"); break;
  default: void import("../agents/server.js");
}
