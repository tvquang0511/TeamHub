import { Router } from "express";

import { authJwt } from "../../common/middlewares/authJwt";
import { labelsRateLimit } from "../../common/middlewares/rateLimit";
import { sprintsController } from "./sprints.controller";

const router = Router();

router.use(authJwt);
router.use(labelsRateLimit);

router.get("/", sprintsController.list);
router.post("/", sprintsController.create);
router.patch("/:id", sprintsController.update);
router.post("/:id/complete", sprintsController.complete);
router.delete("/:id", sprintsController.delete);

export const sprintsRoutes = router;
