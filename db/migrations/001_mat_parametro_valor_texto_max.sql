-- BD_CONTROL_PRENATAL · Motor de reglas AP parametrizable desde la BD (plan motor-reglas-bd, 2026-12-16).
-- Amplía mat_parametro_valor.texto a NVARCHAR(MAX) para guardar el paquete JSON firmado del motor
-- (código AP.REGLAS.PAQUETE) y exige JSON válido en ese código. Requiere aprobación de FVL: la tabla
-- también la usan CPN y HPP (el cambio solo amplía la columna). Idempotente.
SET XACT_ABORT ON;
IF DB_NAME() <> N'BD_CONTROL_PRENATAL'
    THROW 51000, 'Aplique la migración sobre BD_CONTROL_PRENATAL.', 1;
IF OBJECT_ID(N'dbo.mat_parametro_valor', N'U') IS NULL OR OBJECT_ID(N'dbo.mat_parametro_version', N'U') IS NULL
    THROW 51001, 'Faltan dbo.mat_parametro_version o dbo.mat_parametro_valor (DDL de FVL).', 1;

BEGIN TRANSACTION;

IF EXISTS (SELECT 1 FROM sys.columns
           WHERE object_id = OBJECT_ID(N'dbo.mat_parametro_valor') AND name = N'texto' AND max_length <> -1)
BEGIN
    -- SQL Server no permite cambiar una columna usada por una restricción CHECK: se quita y se vuelve a crear igual.
    IF OBJECT_ID(N'dbo.CK_mat_parametro_valor_1', N'C') IS NOT NULL
        ALTER TABLE dbo.mat_parametro_valor DROP CONSTRAINT CK_mat_parametro_valor_1;
    ALTER TABLE dbo.mat_parametro_valor ALTER COLUMN texto NVARCHAR(MAX) NULL;
    ALTER TABLE dbo.mat_parametro_valor WITH CHECK ADD CONSTRAINT CK_mat_parametro_valor_1
        CHECK ((numero IS NULL AND texto IS NOT NULL) OR (numero IS NOT NULL AND texto IS NULL));
END;

IF OBJECT_ID(N'dbo.CK_mat_parametro_valor_2', N'C') IS NULL
    EXEC(N'ALTER TABLE dbo.mat_parametro_valor WITH CHECK ADD CONSTRAINT CK_mat_parametro_valor_2
        CHECK (codigo <> ''AP.REGLAS.PAQUETE'' OR ISJSON(texto) = 1)');

COMMIT;
