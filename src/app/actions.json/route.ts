import { actionsJson, actionsOptions } from "@/lib/server/blinks";

export async function GET() {
  return actionsJson({
    rules: [
      {
        pathPattern: "/pay/*",
        apiPath: "/api/actions/pay/*",
      },
      {
        pathPattern: "/guard*",
        apiPath: "/api/actions/check/*",
      },
    ],
  });
}

export async function OPTIONS() {
  return actionsOptions();
}
