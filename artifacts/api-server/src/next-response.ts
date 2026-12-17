// The preserved Next handlers only use NextResponse.json(). Node's native
// Response has the same JSON/status/header contract, including instanceof Response.
export const NextResponse = Response;
