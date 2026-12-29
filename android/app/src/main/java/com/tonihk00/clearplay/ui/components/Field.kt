package com.tonihk00.clearplay.ui.components

import com.tonihk00.clearplay.ui.liquid.*
import androidx.annotation.DrawableRes
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.heightIn
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.text.BasicTextField
import androidx.compose.foundation.text.KeyboardActions
import androidx.compose.foundation.text.KeyboardOptions
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.graphics.SolidColor
import androidx.compose.ui.text.input.PasswordVisualTransformation
import androidx.compose.ui.text.input.TextFieldValue
import androidx.compose.ui.text.input.VisualTransformation
import androidx.compose.ui.unit.dp
import com.tonihk00.clearplay.R
import com.tonihk00.clearplay.ui.theme.Cp

/** Glass text field: faint fill, hairline outline, white caret. */
@Composable
fun GlassField(
    value: String,
    onValueChange: (String) -> Unit,
    placeholder: String,
    modifier: Modifier = Modifier,
    @DrawableRes leadingIcon: Int? = null,
    password: Boolean = false,
    keyboardOptions: KeyboardOptions = KeyboardOptions.Default,
    keyboardActions: KeyboardActions = KeyboardActions.Default,
    pinned: Boolean = false,
) {
    BasicTextField(
        value = value,
        onValueChange = onValueChange,
        modifier = modifier,
        singleLine = true,
        textStyle = MaterialTheme.typography.bodyLarge.copy(color = Cp.TextStrong),
        cursorBrush = SolidColor(Cp.TextStrong),
        visualTransformation = if (password) PasswordVisualTransformation() else VisualTransformation.None,
        keyboardOptions = keyboardOptions,
        keyboardActions = keyboardActions,
        decorationBox = { FieldGlass(value.isEmpty(), placeholder, leadingIcon, !password, { onValueChange("") }, pinned, it) },
    )
}

/** The same, and it says where the cursor is. */
@Composable
fun GlassField(
    value: TextFieldValue,
    onValueChange: (TextFieldValue) -> Unit,
    placeholder: String,
    modifier: Modifier = Modifier,
    keyboardOptions: KeyboardOptions = KeyboardOptions.Default,
    keyboardActions: KeyboardActions = KeyboardActions.Default,
) {
    BasicTextField(
        value = value,
        onValueChange = onValueChange,
        modifier = modifier,
        singleLine = true,
        textStyle = MaterialTheme.typography.bodyLarge.copy(color = Cp.TextStrong),
        cursorBrush = SolidColor(Cp.TextStrong),
        keyboardOptions = keyboardOptions,
        keyboardActions = keyboardActions,
        decorationBox = { FieldGlass(value.text.isEmpty(), placeholder, null, true, { onValueChange(TextFieldValue()) }, false, it) },
    )
}

@Composable
private fun FieldGlass(empty: Boolean, placeholder: String, @DrawableRes leadingIcon: Int?, clearable: Boolean, onClear: () -> Unit, pinned: Boolean, inner: @Composable () -> Unit) {
    Row(
        (if (pinned) Modifier.liquidGlass(LiquidTokens.Piece.ThinRegular, LocalSurface.current,
            androidx.compose.foundation.shape.CircleShape)
        else Modifier.glassPanel(RoundedCornerShape(14.dp), strong = true)).padding(horizontal = 14.dp, vertical = 13.dp)
            // As high without the button that clears it as with it.
            .heightIn(min = 24.dp),
        verticalAlignment = Alignment.CenterVertically,
    ) {
        if (leadingIcon != null) {
            CpIcon(leadingIcon, size = 18.dp, tint = Cp.TextFaint)
            Spacer(Modifier.width(10.dp))
        }
        Box(Modifier.weight(1f)) {
            if (empty) Text(placeholder, style = MaterialTheme.typography.bodyLarge, color = Cp.TextFaint)
            inner()
        }
        if (!empty && clearable) {
            IconButtonCp(R.drawable.ic_x, "Clear", onClear, size = 24.dp, iconSize = 16.dp, tint = Cp.TextFaint)
        }
    }
}
