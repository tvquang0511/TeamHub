import { Router } from "express";

import { authJwt } from "../../common/middlewares/authJwt";
import { labelsRateLimit } from "../../common/middlewares/rateLimit";
import { topicsController } from "./topics.controller";

const router = Router();

router.use(authJwt);
router.use(labelsRateLimit);

router.get("/", topicsController.list);
router.post("/", topicsController.create);
router.patch("/:id", topicsController.update);
router.delete("/:id", topicsController.delete);

export const topicsRoutes = router;
