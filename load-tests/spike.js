import http from "k6/http";
import { check, sleep } from "k6";

const tokens = JSON.parse(open("./tokens.json"));
const config = JSON.parse(open("./config.json"));

export const options = {
  scenarios: {
    spike: {
      executor: "ramping-vus",
      startVUs: 10,
      stages: [
        { duration: "15s", target: 100 },
        { duration: "10s", target: Number(__ENV.PEAK_VUS || 1000) },
        { duration: "30s", target: Number(__ENV.PEAK_VUS || 1000) },
        { duration: "15s", target: 0 },
      ],
      gracefulRampDown: "5s",
    },
  },
  thresholds: {
    http_req_failed: ["rate<0.05"],
    http_req_duration: ["p(95)<1500"],
  },
};

export default function () {
  const token = tokens[(__VU - 1) % tokens.length];
  const response = http.get(
    `${__ENV.BASE_URL || "http://localhost:3000"}/api/v1/drops/${config.dropId}`,
    { headers: { Authorization: `Bearer ${token}` } },
  );
  check(response, { "drop read succeeds": (r) => r.status === 200 });
  sleep(0.25);
}
