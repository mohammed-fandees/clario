import { Router } from 'express';

class ProductController {
  list(req, res) {}
  show = (req, res) => {};
}

export class ProductRoutes {
  public router = Router();
  private controller = new ProductController();

  constructor() {
    this.router.get('/', this.controller.list.bind(this.controller));
    this.router.get('/:id', this.controller.show);
  }
}
