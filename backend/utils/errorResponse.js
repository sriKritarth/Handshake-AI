/**
 * Standard API Error Response Helper
 * Keeps stack traces and internal DB errors in server logs only.
 */
function sendErrorResponse(res, err, fallbackMessage = "Internal server error") {
  let statusCode = err?.statusCode || 500;

  if (statusCode === 500 && err?.message?.toLowerCase().includes("not found")) {
    statusCode = 404;
  }

  const isServerError = statusCode >= 500;

  if (isServerError) {
    console.error("[SERVER_ERROR]", {
      message: err?.message,
      stack: err?.stack,
    });
  }

  const statusLabel = err?.status || (statusCode === 410 ? "EXPIRED" : "ERROR");
  const errorCode =
    err?.errorCode ||
    (statusCode === 410
      ? "SESSION_EXPIRED"
      : statusCode === 404
        ? "NOT_FOUND"
        : isServerError
          ? "INTERNAL_ERROR"
          : "BAD_REQUEST");

  const safeMessage =
    isServerError && process.env.NODE_ENV === "production"
      ? fallbackMessage
      : err?.message || fallbackMessage;

  return res.status(statusCode).json({
    success: false,
    status: statusLabel,
    error_code: errorCode,
    message: safeMessage,
    ...(process.env.NODE_ENV === "development" && isServerError && { debug: err?.message }),
  });
}

module.exports = { sendErrorResponse };
