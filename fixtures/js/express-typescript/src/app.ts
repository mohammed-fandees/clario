import express, { type Application } from 'express';
import { audit, authenticate } from './middleware.js';
import orders from './routes/orders.js';
import { ProductRoutes } from './routes/products.js';
import { createReportsRouter } from './routes/reports.js';

const API = '/api/v1';

export class App {
  public app: Application;

  constructor() {
    this.app = express();
    this.useMiddleware();
    this.useRoutes();
    this.useErrors();
  }

  private useErrors() {
    this.app.use((err: Error, req, res, next) => {
      res.status(500).end();
    });
  }

  private useRoutes() {
    this.app.use(`${API}/orders`, orders);
    this.app.use(API + '/products', new ProductRoutes().router);
    this.app.use('/reports', createReportsRouter());
  }

  private useMiddleware() {
    this.app.use(audit);
    this.app.use('/api', authenticate);
  }
}

new App();
