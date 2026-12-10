import express from "express";
const router = express.Router();

import auth from "../middleware/auth.js";
import checkSubscription from "../middleware/checkSubscription.js";
import roleCheck from "../middleware/roleCheck.js";
import attendanceController from "../controllers/attendanceController.js";

router.post(
  "/",
  auth,
  checkSubscription,
  roleCheck(["superadmin", "companyadmin", "hradmin"]),
  attendanceController.markAttendance
);

router.get(
  "/",
  auth,
  checkSubscription,
  roleCheck(["superadmin", "companyadmin", "hradmin", "payrolladmin"]),
  attendanceController.getAttendance
);

router.delete(
  "/:id",
  auth,
  checkSubscription,
  roleCheck(["superadmin", "companyadmin", "hradmin"]),
  attendanceController.deleteAttendance
);

export default router;