"""permiso `pos.cobrar` y `ventas.descuento_global_pct`

* `pos.cobrar`: confirmar una venta (o cobrar una venta en espera) y registrar devoluciones desde una caja. Se asigna a
  todos los roles que hoy pueden abrir turno (`cajas.turno.abrir`). El rol `vendedor` NO lo tiene: arma ventas en
  espera (`pos.vender`) pero no cobra. El backend lo exige; la interfaz solo lo usa para decidir qué mostrar.

* `ventas.ventas.descuento_global_pct` (0..100, por defecto 0): % de descuento global con que se armó el carrito.
  Solo informa (el descuento ya está repartido en cada línea): el POS lo usa para avisar, al retomar una venta en
  espera, que «el descuento global se aplicó a cada línea».

Revision ID: 0013
Revises: 0012
Create Date: 2026-11-12
"""

from typing import Sequence, Union

import sqlalchemy as sa
from alembic import op

revision: str = "0013"
down_revision: Union[str, None] = "0012"
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None


def upgrade() -> None:
    op.add_column(
        "ventas",
        sa.Column("descuento_global_pct", sa.Numeric(precision=7, scale=4), server_default="0", nullable=False),
        schema="ventas",
    )
    op.create_check_constraint(
        op.f("ck_ventas_descuento_global_rango"),
        "ventas",
        "descuento_global_pct BETWEEN 0 AND 100",
        schema="ventas",
    )
    bind = op.get_bind()
    bind.execute(
        sa.text(
            "INSERT INTO identidad.permisos (codigo, modulo, descripcion, requiere_autorizacion) "
            "VALUES ('pos.cobrar', 'pos', 'Cobrar ventas y registrar devoluciones en la caja (exige ser el dueño del turno)', false) "
            "ON CONFLICT DO NOTHING"
        )
    )
    bind.execute(
        sa.text(
            "INSERT INTO identidad.roles_permisos (rol_id, permiso_codigo) "
            "SELECT rol_id, 'pos.cobrar' FROM identidad.roles_permisos WHERE permiso_codigo = 'cajas.turno.abrir' "
            "ON CONFLICT DO NOTHING"
        )
    )


def downgrade() -> None:
    op.drop_constraint(op.f("ck_ventas_descuento_global_rango"), "ventas", schema="ventas", type_="check")
    op.drop_column("ventas", "descuento_global_pct", schema="ventas")
    bind = op.get_bind()
    bind.execute(sa.text("DELETE FROM identidad.roles_permisos WHERE permiso_codigo = 'pos.cobrar'"))
    bind.execute(sa.text("DELETE FROM identidad.permisos WHERE codigo = 'pos.cobrar'"))
