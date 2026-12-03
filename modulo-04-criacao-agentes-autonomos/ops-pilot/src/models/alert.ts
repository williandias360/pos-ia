import {
  DataTypes,
  Model,
  type InferAttributes,
  type InferCreationAttributes,
  type Sequelize,
} from "sequelize";
import type { AlertStatus, Criticality } from "../store/ops-store.js";

export class AlertModel extends Model<
  InferAttributes<AlertModel>,
  InferCreationAttributes<AlertModel>
> {
  declare id: string;
  declare serviceId: string;
  declare title: string;
  declare severity: Criticality;
  declare status: AlertStatus;
  declare createdAt: Date;
  declare resolvedAt: Date | null;

  static initModel(sequelize: Sequelize): typeof AlertModel {
    AlertModel.init(
      {
        id: {
          type: DataTypes.STRING(64),
          primaryKey: true,
          allowNull: false,
        },
        serviceId: {
          type: DataTypes.STRING(64),
          allowNull: false,
          references: { model: "services", key: "id" },
        },
        title: {
          type: DataTypes.STRING(200),
          allowNull: false,
        },
        severity: {
          type: DataTypes.ENUM("low", "medium", "high", "critical"),
          allowNull: false,
        },
        status: {
          type: DataTypes.ENUM("firing", "resolved"),
          allowNull: false,
        },
        createdAt: {
          type: DataTypes.DATE,
          allowNull: false,
        },
        resolvedAt: {
          type: DataTypes.DATE,
          allowNull: true,
        },
      },
      {
        sequelize,
        tableName: "alerts",
        modelName: "Alert",
        timestamps: false,
        indexes: [{ fields: ["status"] }, { fields: ["serviceId"] }],
      },
    );

    return AlertModel;
  }
}
