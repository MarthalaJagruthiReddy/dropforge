import http from "k6/http";
import { check } from "k6";
import { Counter, Rate } from "k6/metrics";
import exec from "k6/execution";

const tokens = JSON.parse(open("./tokens.json"));
const config = JSON.parse(open("./config.json"));
http.setResponseCallback(http.expectedStatuses({ min: 200, max: 399 }, 409, 429));

const success = new Counter("reservation_successes");
const validResponses = new Rate("valid_reservation_responses");

const vus = Number(__ENV.VUS || Math.min(tokens.length, 1000));
const attempts = Number(__ENV.ATTEMPTS || tokens.length);

export const options = {
  scenarios: {
    flash_sale: {
      executor: "shared-iterations",
      vus,
      iterations: attempts,
      maxDuration: __ENV.MAX_DURATION || "2m",
    },
  },
  thresholds: {
    http_req_failed: ["rate<0.02"],
    http_req_duration: ["p(95)<1000"],
    valid_reservation_responses: ["rate>0.99"],
  },
};

export default function () {
  const token = tokens[exec.scenario.iterationInTest % tokens.length];
  const response = http.post(
    `${__ENV.BASE_URL || "http://localhost:3000"}/api/v1/reservations/drops/${config.dropId}`,
    null,
    { headers: { Authorization: `Bearer ${token}` } },
  );

  const valid = check(response, {
    "reservation returns created or expected conflict": (r) => r.status === 201 || r.status === 409 || r.status === 429,
  });
  validResponses.add(valid);
  if (response.status === 201) success.add(1);
}
